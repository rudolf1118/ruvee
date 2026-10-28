import type {
  ItemDraft,
  ItemSummary,
  SyncStatus,
  UnlockedVault,
  VaultErrorCode,
  VaultEvent,
  VaultMethod,
  VaultMethods,
} from '@ruvee/vault';
import { AppState, type AppStateStatus } from 'react-native';
import { nativeOpaqueClient } from '../crypto/opaque-client';
import { clipboard } from '../platform/clipboard';
import { MobileDeviceStore } from '../storage/device-store';
import { setAppearancePreference, type AppearancePreference } from '../ui/theme';
import { startVault, VaultCallError, type VaultRuntime } from './runtime';

/**
 * The app's state machine around the shared engine: one per process, so every screen (and the
 * autofill screen, which runs in its own activity in the same process) sees the same vault.
 *
 * Lock policy (sync-protocol.md §Memory and lock, D-10, docs/mobile/storage-policy.md):
 * - the app leaving the foreground locks at once; a system file dialog the user opened from the
 *   app (an export) is the one exception, for at most two minutes;
 * - a period without a touch locks: 15 minutes, or less if the user chose so;
 * - a lock button locks;
 * - the session ending locks; revocation erases the local copy (the engine wipes the store) and
 *   forgets the tokens;
 * - a process that dies takes every key with it: keys live only in this process's memory, so a
 *   restart always starts locked.
 */

export type Screen =
  | { readonly name: 'boot' }
  | { readonly name: 'fatal'; readonly message: string }
  | { readonly name: 'server' }
  | { readonly name: 'signin' }
  | { readonly name: 'pair'; readonly username: string }
  | { readonly name: 'locked'; readonly username: string; readonly reason?: LockReason }
  | { readonly name: 'vault' }
  | { readonly name: 'revoked' };

export type LockReason = 'manual' | 'background' | 'idle' | 'session_expired' | 'logout';

/** The idle lock never waits longer than D-10's 15 minutes. */
export const AUTO_LOCK_CHOICES = [1, 5, 15] as const;
export type AutoLockMinutes = (typeof AUTO_LOCK_CHOICES)[number];

export interface Preferences {
  readonly appearance: AppearancePreference;
  readonly autoLockMinutes: AutoLockMinutes;
}

export interface Snapshot {
  readonly screen: Screen;
  readonly items: readonly ItemSummary[];
  readonly sync: SyncStatus | null;
  readonly notice: UnlockedVault['sessionProblem'] | null;
  readonly covered: boolean;
  readonly origin: string | null;
  readonly username: string;
  readonly deviceId: string | null;
  readonly preferences: Preferences;
}

export class UiError extends Error {
  constructor(
    readonly code: VaultErrorCode,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
  }
}

function toUiError(error: unknown): UiError {
  if (error instanceof UiError) return error;
  if (error instanceof VaultCallError)
    return new UiError(error.payload.code, error.payload.retryAfterSeconds);
  return new UiError('internal');
}

const SYNC_INTERVAL_MS = 60_000;
const EXTERNAL_HOLD_MS = 2 * 60_000;
const SERVER_SETTING = 'serverOrigin';
const APPEARANCE_SETTING = 'appearance';
const AUTO_LOCK_SETTING = 'autoLockMinutes';

type Params<M extends VaultMethod> =
  Parameters<VaultMethods[M]> extends [] ? [] : Parameters<VaultMethods[M]>;
type Result<M extends VaultMethod> = Awaited<ReturnType<VaultMethods[M]>>;

class VaultController {
  private snapshot: Snapshot = {
    screen: { name: 'boot' },
    items: [],
    sync: null,
    notice: null,
    covered: false,
    origin: null,
    username: '',
    deviceId: null,
    preferences: { appearance: 'system', autoLockMinutes: 15 },
  };
  private readonly listeners = new Set<() => void>();
  private store: MobileDeviceStore | null = null;
  private runtime: VaultRuntime | null = null;
  /** True from the moment a vault view is shown until the next lock; events before it are stale. */
  private open = false;
  private lastTouch = Date.now();
  private holdUntil = 0;
  private started = false;
  private syncTimer: ReturnType<typeof setInterval> | null = null;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = () => this.snapshot;

  private set(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    if (patch.screen) this.screenChanged();
    for (const listener of this.listeners) listener();
  }

  private clearVaultView(): Partial<Snapshot> {
    return { items: [], sync: null, notice: null };
  }

  // ---- Start ----

  /** Opens the store and routes; then watches the app lifecycle. Idempotent. */
  start() {
    if (this.started) return;
    this.started = true;
    void this.boot();
    AppState.addEventListener('change', (state: AppStateStatus) => {
      this.set({ covered: state !== 'active' });
      if (state === 'background' && Date.now() > this.holdUntil) {
        const name = this.snapshot.screen.name;
        if (name === 'vault' || name === 'pair') this.lockNow('background');
      }
      if (state === 'active') this.holdUntil = 0;
    });
    setInterval(() => {
      const limit = this.snapshot.preferences.autoLockMinutes * 60_000;
      if (this.snapshot.screen.name === 'vault' && Date.now() - this.lastTouch >= limit)
        this.lockNow('idle');
    }, 15_000);
  }

  private async boot() {
    try {
      const s = await MobileDeviceStore.open();
      this.store = s;
      const appearance = (await s.setting(APPEARANCE_SETTING)) as AppearancePreference | undefined;
      const minutes = Number(await s.setting(AUTO_LOCK_SETTING));
      const preferences: Preferences = {
        appearance: appearance === 'light' || appearance === 'dark' ? appearance : 'system',
        autoLockMinutes: (AUTO_LOCK_CHOICES as readonly number[]).includes(minutes)
          ? (minutes as AutoLockMinutes)
          : 15,
      };
      setAppearancePreference(preferences.appearance);
      this.set({ preferences });
      const saved = await s.setting(SERVER_SETTING);
      if (saved) await this.connect(saved);
      await this.route();
    } catch (e) {
      // A crypto self-test failure lands here too: the vault never opens on primitives that
      // disagree with the web (src/crypto/ruvee-crypto.ts).
      this.set({
        screen: { name: 'fatal', message: e instanceof Error ? e.name : 'startup failed' },
      });
    }
  }

  private readonly onEvent = (event: VaultEvent) => {
    if (!this.open) return;
    if (event.event === 'items') this.set({ items: event.items });
    else if (event.event === 'sync') this.set({ sync: event.status });
    else if (event.event === 'ended') {
      const current = this.runtime;
      this.open = false;
      this.runtime?.lock();
      if (event.reason === 'device_revoked') {
        void current?.forgetTokens().catch(() => undefined);
        clipboard.clear();
        this.set({ ...this.clearVaultView(), screen: { name: 'revoked' } });
      } else
        this.set({
          ...this.clearVaultView(),
          screen: { name: 'locked', username: this.snapshot.username, reason: 'session_expired' },
        });
    }
  };

  private async connect(origin: string) {
    const s = this.store;
    if (!s) return;
    this.runtime?.close();
    this.runtime = await startVault({
      origin,
      store: s,
      opaque: nativeOpaqueClient(),
      onEvent: this.onEvent,
    });
    this.set({ origin });
  }

  private async route() {
    const r = this.runtime;
    if (!r) {
      this.set({ screen: { name: 'server' } });
      return;
    }
    const phase = await r.call('phase');
    if (phase.phase === 'new') this.set({ screen: { name: 'signin' }, username: '' });
    else if (phase.phase === 'pending')
      this.set({ screen: { name: 'pair', username: phase.username }, username: phase.username });
    else
      this.set({ screen: { name: 'locked', username: phase.username }, username: phase.username });
  }

  private screenChanged() {
    const inVault = this.snapshot.screen.name === 'vault';
    if (inVault && !this.syncTimer)
      this.syncTimer = setInterval(() => {
        if (AppState.currentState === 'active')
          void this.runtime?.call('sync').then(
            (sync) => {
              if (this.open) this.set({ sync });
            },
            () => undefined,
          );
      }, SYNC_INTERVAL_MS);
    if (!inVault && this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private lockNow(reason: LockReason) {
    const r = this.runtime;
    if (!r) return;
    this.open = false;
    r.lock();
    const s = this.snapshot.screen;
    const screen: Screen =
      s.name === 'vault' || s.name === 'locked'
        ? { name: 'locked', username: this.snapshot.username, reason }
        : s;
    this.set({ ...this.clearVaultView(), screen });
  }

  private opened(vault: UnlockedVault) {
    this.open = true;
    this.lastTouch = Date.now();
    this.set({
      items: vault.items,
      sync: vault.sync,
      notice: vault.sessionProblem ?? null,
      username: vault.username,
      deviceId: vault.deviceId,
      screen: { name: 'vault' },
    });
  }

  /** Any engine method, with its error mapped for the UI. */
  async call<M extends VaultMethod>(method: M, ...params: Params<M>): Promise<Result<M>> {
    const r = this.runtime;
    if (!r) throw new UiError('internal');
    try {
      return await r.call(method, ...params);
    } catch (e) {
      throw toUiError(e);
    }
  }

  private async refreshItems() {
    if (this.open) this.set({ items: await this.call('items') });
  }

  // ---- Actions ----

  touched() {
    this.lastTouch = Date.now();
  }

  /** The next time the app leaves the screen within two minutes, it covers instead of locking. */
  holdLockForSystemDialog() {
    this.holdUntil = Date.now() + EXTERNAL_HOLD_MS;
  }

  async setServer(origin: string) {
    await this.store?.putSetting(SERVER_SETTING, origin);
    await this.connect(origin);
    await this.route();
  }

  async changeServer() {
    // Only before this device holds an account: an enrolled device stays with its server.
    const phase = await this.call('phase');
    if (phase.phase !== 'new') return;
    await this.store?.putSetting(SERVER_SETTING, null);
    this.runtime?.close();
    this.runtime = null;
    this.set({ origin: null, screen: { name: 'server' } });
  }

  async signIn(username: string, password: string) {
    const phase = await this.call('login', { username, password });
    if (phase.phase === 'enrolled')
      this.set({ screen: { name: 'locked', username: phase.username }, username: phase.username });
    else if (phase.phase === 'pending')
      this.set({ screen: { name: 'pair', username: phase.username }, username: phase.username });
  }

  needsPairingPassword() {
    return this.call('pairingNeedsPassword');
  }

  async joinPairing(code: string, password?: string) {
    await this.call('pairingJoin', password ? { code, password } : { code });
  }

  /** One poll; true once this device is enrolled and the vault is open. */
  async pairingStep(): Promise<boolean> {
    const status = await this.call('pairingWait');
    if (status.state !== 'enrolled') return false;
    this.opened(status.vault);
    return true;
  }

  async unlock(password: string, previousPassword?: string) {
    const vault = await this.call(
      'unlock',
      previousPassword ? { password, previousPassword } : { password },
    );
    this.opened(vault);
  }

  lock() {
    this.lockNow('manual');
  }

  async logout() {
    await this.call('logout');
    await this.runtime?.forgetTokens();
    clipboard.clear();
    this.lockNow('logout');
  }

  async syncNow() {
    this.set({ sync: await this.call('sync') });
  }

  detail(id: string) {
    return this.call('detail', { id });
  }

  secret(id: string) {
    return this.call('secret', { id });
  }

  conflict(id: string) {
    return this.call('conflict', { id });
  }

  async resolveConflict(id: string, choice: 'mine' | 'theirs' | 'both') {
    await this.call('resolveConflict', { id, choice });
    await this.refreshItems();
  }

  async save(draft: ItemDraft) {
    const summary = await this.call('save', { draft });
    await this.refreshItems();
    return summary;
  }

  async setFavorite(id: string, favorite: boolean) {
    const summary = await this.call('setFavorite', { id, favorite });
    await this.refreshItems();
    return summary;
  }

  async trash(id: string) {
    await this.call('trash', { id });
    await this.refreshItems();
  }

  async restore(id: string) {
    await this.call('restore', { id });
    await this.refreshItems();
  }

  async purge(id: string) {
    await this.call('purge', { id });
    await this.refreshItems();
  }

  /** Erases this device's copy and keys (start over); the account on the server is untouched. */
  async eraseDevice(pendingSeen: number, conflictsSeen: number) {
    await this.call('startOver', {
      confirm: 'erase-this-device',
      withoutExport: true,
      pendingSeen,
      conflictsSeen,
    });
    await this.runtime?.forgetTokens();
    clipboard.clear();
    this.open = false;
    this.set({ ...this.clearVaultView(), username: '', deviceId: null });
    await this.route();
  }

  startAgain() {
    this.set({ screen: { name: 'signin' } });
  }

  async setAppearance(appearance: AppearancePreference) {
    setAppearancePreference(appearance);
    this.set({ preferences: { ...this.snapshot.preferences, appearance } });
    await this.store?.putSetting(APPEARANCE_SETTING, appearance === 'system' ? null : appearance);
  }

  async setAutoLock(autoLockMinutes: AutoLockMinutes) {
    this.set({ preferences: { ...this.snapshot.preferences, autoLockMinutes } });
    await this.store?.putSetting(AUTO_LOCK_SETTING, String(autoLockMinutes));
  }
}

export const controller = new VaultController();
