import type {
  ItemDraft,
  ItemSummary,
  SyncStatus,
  UnlockedVault,
  VaultErrorCode,
  VaultEvent,
  VaultMethod,
  VaultMethods,
  ConflictView,
} from '@ruvee/vault';
import { AppState, type AppStateStatus } from 'react-native';
import { nativeOpaqueClient } from '../crypto/opaque-client';
import { biometric, BiometricError, type BiometricStatus } from '../platform/biometric';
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
 *
 * Biometric unlock (src/platform/biometric.ts) only replaces typing the master password: the
 * password comes out of a biometric-bound Keystore key and goes through the same engine unlock.
 */

export type Screen =
  | { readonly name: 'boot' }
  | { readonly name: 'fatal'; readonly message: string }
  | { readonly name: 'welcome' }
  | { readonly name: 'server' }
  | { readonly name: 'signin' }
  | { readonly name: 'create' }
  | { readonly name: 'recover'; readonly username: string }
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
  readonly biometric: BiometricStatus;
  /** Shown once after a password unlock: whether to turn biometric unlock on. */
  readonly offerBiometric: boolean;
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
const BIOMETRIC_OFFERED_SETTING = 'biometricOffered';
/** How long the password just typed may wait in memory for the "turn on biometrics?" answer. */
const OFFER_TTL_MS = 60_000;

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
    biometric: { availability: 'unavailable', enabled: false, username: null, securityLevel: null },
    offerBiometric: false,
  };
  /** The password of the unlock that raised the offer; dropped on answer, lock or timeout. */
  private offeredPassword: string | null = null;
  private offerTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();
  private store: MobileDeviceStore | null = null;
  private runtime: VaultRuntime | null = null;
  /** True from the moment a vault view is shown until the next lock; events before it are stale. */
  private open = false;
  private lastTouch = Date.now();
  private holdUntil = 0;
  private started = false;
  /** Where the server screen leads once the address is set: chosen on the welcome screen. */
  private next: 'signin' | 'create' = 'signin';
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
      await this.refreshBiometric();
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
        void this.forgetBiometric();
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
    // A phone with no account starts on the welcome screen, every launch until it has one.
    if (!r) {
      this.set({ screen: { name: 'welcome' } });
      return;
    }
    const phase = await r.call('phase');
    if (phase.phase === 'new') this.set({ screen: { name: 'welcome' }, username: '' });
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
    this.dropOffer();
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

  /** "Log in" on the welcome screen: the server address first if none is set yet. */
  welcomeLogIn() {
    this.next = 'signin';
    this.set({ screen: { name: this.runtime ? 'signin' : 'server' } });
  }

  /** "Create an account" on the welcome screen, through the server address the same way. */
  welcomeCreate() {
    this.next = 'create';
    this.set({ screen: { name: this.runtime ? 'create' : 'server' } });
  }

  showWelcome() {
    this.set({ screen: { name: 'welcome' } });
  }

  async setServer(origin: string) {
    await this.store?.putSetting(SERVER_SETTING, origin);
    await this.connect(origin);
    const phase = await this.call('phase');
    if (phase.phase === 'new') this.set({ screen: { name: this.next }, username: '' });
    else await this.route();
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
    await this.maybeOfferBiometric(password);
  }

  /**
   * Unlock with the password the biometric key protects. The engine checks it like a typed one;
   * if it no longer opens the vault (the password was changed on another device), biometric
   * unlock is turned off and the user types the new password.
   */
  async unlockWithBiometric(): Promise<'unlocked' | 'cancelled'> {
    let password: string;
    try {
      password = await biometric.unlock();
    } catch (e) {
      await this.refreshBiometric();
      if (e instanceof BiometricError && e.reason === 'cancelled') return 'cancelled';
      throw e;
    }
    try {
      this.opened(await this.call('unlock', { password }));
      return 'unlocked';
    } catch (e) {
      const error = toUiError(e);
      if (error.code === 'wrong_password' || error.code === 'previous_password_required') {
        await this.forgetBiometric();
        throw new BiometricError('invalidated');
      }
      throw error;
    }
  }

  private async maybeOfferBiometric(password: string) {
    const status = await this.refreshBiometric();
    if (status.availability !== 'available' || status.enabled) return;
    if ((await this.store?.setting(BIOMETRIC_OFFERED_SETTING)) === '1') return;
    this.dropOffer();
    this.offeredPassword = password;
    this.offerTimer = setTimeout(() => this.dropOffer(), OFFER_TTL_MS);
    this.set({ offerBiometric: true });
  }

  private dropOffer() {
    this.offeredPassword = null;
    if (this.offerTimer) clearTimeout(this.offerTimer);
    this.offerTimer = null;
    if (this.snapshot.offerBiometric) this.set({ offerBiometric: false });
  }

  /** The answer to the one-time offer after a password unlock. */
  async answerBiometricOffer(accept: boolean) {
    const password = this.offeredPassword;
    this.dropOffer();
    await this.store?.putSetting(BIOMETRIC_OFFERED_SETTING, '1');
    if (accept && password) await this.enableBiometricWith(password);
  }

  /** From Settings: the master password is checked by the engine first. */
  async enableBiometric(password: string) {
    this.opened(await this.call('unlock', { password }));
    await this.enableBiometricWith(password);
  }

  private async enableBiometricWith(password: string) {
    try {
      await biometric.enable(this.snapshot.username, password);
    } finally {
      await this.refreshBiometric();
    }
  }

  async disableBiometric() {
    await this.forgetBiometric();
  }

  /** After this phone changed the master password: protect the new one, or turn it off. */
  async passwordChanged(newPassword: string) {
    if (!this.snapshot.biometric.enabled) return;
    try {
      await this.enableBiometricWith(newPassword);
    } catch {
      await this.forgetBiometric();
    }
  }

  async refreshBiometric(): Promise<BiometricStatus> {
    let status = await biometric.status();
    // A protected password for another account (this phone was set up again) is not used.
    if (status.enabled && this.snapshot.username && status.username !== this.snapshot.username) {
      await biometric.disable();
      status = await biometric.status();
    }
    this.set({ biometric: status });
    return status;
  }

  private async forgetBiometric() {
    await biometric.disable();
    await this.refreshBiometric();
  }

  lock() {
    this.lockNow('manual');
  }

  async logout() {
    await this.call('logout');
    await this.runtime?.forgetTokens();
    await this.forgetBiometric();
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

  /** Decided against the draft and the server version the user saw (follow-up review F-16). */
  async resolveConflict(
    seen: Pick<ConflictView, 'itemId' | 'draftId' | 'remoteRevision'>,
    choice: 'mine' | 'theirs' | 'both',
  ) {
    await this.call('resolveConflict', {
      id: seen.itemId,
      draftId: seen.draftId,
      remoteRevision: seen.remoteRevision,
      choice,
    });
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
    await this.forgetBiometric();
    clipboard.clear();
    this.open = false;
    this.set({ ...this.clearVaultView(), username: '', deviceId: null });
    await this.route();
  }

  startAgain() {
    this.set({ screen: { name: 'signin' } });
  }

  // ---- New account and recovery on this phone (SC-8) ----

  showCreate() {
    this.set({ screen: { name: 'create' } });
  }

  /** From sign-in (a new phone) or from the lock screen (a forgotten master password). */
  showRecover(username = '') {
    this.set({ screen: { name: 'recover', username } });
  }

  /** Back from the account or recovery screens to where this phone stands. */
  async cancelOnboarding() {
    await this.route();
  }

  setupBegin(bootstrapToken: string, username: string, password: string) {
    return this.call('setupBegin', { bootstrapToken, username, password });
  }

  setupVerifyKit(recoveryKey: string) {
    return this.call('setupVerifyKit', { recoveryKey });
  }

  async setupFinish() {
    this.opened(await this.call('setupFinish'));
  }

  recoveryBegin(username: string, recoveryKey: string) {
    return this.call('recoveryBegin', { username, recoveryKey });
  }

  recoverySetPassword(password: string) {
    return this.call('recoverySetPassword', { password });
  }

  recoveryVerifyKit(recoveryKey: string) {
    return this.call('recoveryVerifyKit', { recoveryKey });
  }

  async recoveryFinish() {
    const vault = await this.call('recoveryFinish');
    // The master password changed: a protected copy of the old one is useless now.
    await this.forgetBiometric();
    this.opened(vault);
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
