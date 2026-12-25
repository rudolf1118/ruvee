import {
  checkMasterPassword,
  type ActivityEvent,
  type DeviceView,
  type LocalStateView,
  type PairingCode,
  type PairingHostStatus,
  type RecoveryKitView,
} from '@ruvee/vault';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { clipboard } from '../../platform/clipboard';
import { documents } from '../../platform/documents';
import type { VaultApp } from '../../vault/useVaultApp';
import {
  dateLabel,
  dateTimeLabel,
  errorText,
  grouped,
  PLATFORM_NAMES,
  plural,
  relativeTime,
} from '../format';
import {
  AlertIcon,
  CheckIcon,
  CopyIcon,
  DevicesIcon,
  DownloadIcon,
  GlobeIcon,
  PhoneIcon,
  PuzzleIcon,
  ShieldIcon,
  TrashIcon,
} from '../icons';
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  HStack,
  Row,
  Screen,
  Section,
  Segmented,
  Sheet,
  Spinner,
  Stack,
  StrengthMeter,
  T,
  TopBar,
  useToast,
} from '../kit';
import { useNav } from '../nav';
import { radius, space, themed, useColors } from '../theme';

function Page({
  title,
  children,
  footer,
  refresh,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  refresh?: { refreshing: boolean; onRefresh: () => void };
}) {
  const nav = useNav();
  const c = useColors();
  return (
    <Screen
      header={<TopBar title={title} onBack={() => nav.pop()} backTestID="page-back" />}
      {...(footer ? { footer } : {})}
      {...(refresh
        ? {
            refreshControl: (
              <RefreshControl
                refreshing={refresh.refreshing}
                onRefresh={refresh.onRefresh}
                colors={[c.brand]}
                progressBackgroundColor={c.surface}
              />
            ),
          }
        : {})}
    >
      {children}
    </Screen>
  );
}

function Intro({
  icon,
  title,
  body,
}: {
  icon: (color: string) => ReactNode;
  title: string;
  body: string;
}) {
  const s = useStyles();
  const c = useColors();
  return (
    <View style={s.intro}>
      <View style={s.introIcon}>{icon(c.brandText)}</View>
      <T v="heading" header>
        {title}
      </T>
      <T v="body" ink="muted">
        {body}
      </T>
    </View>
  );
}

const platformIcon = (platform: DeviceView['platform']) => (color: string) =>
  platform === 'android' || platform === 'ios' ? (
    <PhoneIcon color={color} size={18} />
  ) : platform === 'extension' ? (
    <PuzzleIcon color={color} size={18} />
  ) : (
    <GlobeIcon color={color} size={18} />
  );

// ---- Devices ----

export function DevicesScreen({ app }: { app: VaultApp }) {
  const toast = useToast();
  const [devices, setDevices] = useState<readonly DeviceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<DeviceView | null>(null);
  const [removing, setRemoving] = useState<DeviceView | null>(null);
  const [reason, setReason] = useState<'retired' | 'lost'>('retired');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    app.actions.call('devices').then(
      (d) => {
        setDevices(d);
        setLoading(false);
      },
      (e: unknown) => {
        setError(errorText(e));
        setLoading(false);
      },
    );
  }, [app.actions]);

  useEffect(load, [load]);

  const active = devices?.filter((d) => d.status !== 'revoked') ?? [];
  const revoked = devices?.filter((d) => d.status === 'revoked') ?? [];

  const deviceRow = (d: DeviceView) => (
    <Row
      key={d.id}
      testID={`device-${d.id}`}
      title={d.current ? `${PLATFORM_NAMES[d.platform]} (this phone)` : PLATFORM_NAMES[d.platform]}
      subtitle={
        d.status === 'revoked'
          ? `Removed ${d.revokedAtMs ? dateLabel(d.revokedAtMs) : ''}`
          : d.status === 'pending'
            ? 'Waiting to be approved'
            : `Last seen ${relativeTime(d.lastSeenAtMs)} · added ${dateLabel(d.enrolledAtMs ?? d.createdAtMs)}`
      }
      icon={platformIcon(d.platform)}
      tint={d.status === 'revoked' ? 'neutral' : 'brand'}
      right={
        d.current ? (
          <Badge label="This phone" tone="success" />
        ) : d.status === 'pending' ? (
          <Badge label="Pending" tone="caution" />
        ) : undefined
      }
      {...(d.status !== 'revoked' ? { onPress: () => setOpen(d) } : {})}
    />
  );

  return (
    <Page title="Your devices" refresh={{ refreshing: loading, onRefresh: load }}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {devices === null ? (
        <Spinner />
      ) : (
        <>
          <Section title={`Signed in · ${String(active.length)}`}>{active.map(deviceRow)}</Section>
          {revoked.length > 0 ? <Section title="Removed">{revoked.map(deviceRow)}</Section> : null}
        </>
      )}

      <Sheet
        visible={open !== null && removing === null}
        onClose={() => setOpen(null)}
        title={open ? PLATFORM_NAMES[open.platform] : ''}
      >
        {open ? (
          <Stack gap={space.md}>
            <T v="small" ink="muted">
              Added {dateTimeLabel(open.enrolledAtMs ?? open.createdAtMs)}
              {open.enrolledVia ? ` by ${open.enrolledVia}` : ''}. Last seen{' '}
              {relativeTime(open.lastSeenAtMs)}.
            </T>
            {open.sessions.length > 0 ? (
              <Section title="Sessions">
                {open.sessions.map((session) => (
                  <Row
                    key={session.id}
                    title={
                      session.current
                        ? 'This session'
                        : session.recovery
                          ? 'Recovery in progress'
                          : 'Session'
                    }
                    subtitle={`Started ${relativeTime(session.createdAtMs)} · used ${relativeTime(session.lastUsedAtMs)}`}
                    chevron={false}
                    right={
                      !session.current && !session.recovery ? (
                        <Button
                          title="Sign out"
                          size="sm"
                          kind="secondary"
                          onPress={() => {
                            app.actions.call('endSession', { sessionId: session.id }).then(
                              () => {
                                toast('Signed out');
                                setOpen(null);
                                load();
                              },
                              (e: unknown) => setError(errorText(e)),
                            );
                          }}
                        />
                      ) : undefined
                    }
                  />
                ))}
              </Section>
            ) : null}
            {!open.current ? (
              <Button
                testID="device-remove"
                title="Remove this device"
                kind="dangerSoft"
                icon={(col) => <TrashIcon color={col} size={18} />}
                onPress={() => {
                  setRemoving(open);
                  setPassword('');
                  setReason('retired');
                }}
              />
            ) : (
              <T v="caption" ink="muted">
                To remove this phone, use Erase this phone in Settings, or remove it from another
                device.
              </T>
            )}
          </Stack>
        ) : null}
      </Sheet>

      <Sheet
        visible={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove this device?"
      >
        <T v="small" ink="secondary">
          It is signed out and can no longer sync. If it was lost or stolen, Ruvee also replaces
          your Secret Key, so a copy on that device can't be opened with your password alone.
        </T>
        <Segmented
          testID="device-remove-reason"
          value={reason}
          onChange={setReason}
          options={[
            { value: 'retired', label: 'I no longer use it' },
            { value: 'lost', label: 'Lost or stolen' },
          ]}
        />
        <Field
          label="Master password"
          testID="device-remove-password"
          value={password}
          onChangeText={setPassword}
          secure
          autoCapitalize="none"
        />
        <Button
          testID="device-remove-confirm"
          title="Remove device"
          kind="danger"
          busy={busy}
          disabled={!password}
          onPress={() => {
            if (!removing) return;
            setBusy(true);
            setTimeout(() => {
              app.actions.call('revokeDevice', { deviceId: removing.id, reason, password }).then(
                (r) => {
                  setBusy(false);
                  setRemoving(null);
                  setOpen(null);
                  setPassword('');
                  toast(
                    r.secretKeyRotated ? 'Device removed · Secret Key replaced' : 'Device removed',
                  );
                  load();
                },
                (e: unknown) => {
                  setBusy(false);
                  setError(errorText(e));
                  setRemoving(null);
                },
              );
            }, 50);
          }}
        />
      </Sheet>
    </Page>
  );
}

// ---- Add a device (this phone shows the code and approves) ----

export function AddDeviceScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  const toast = useToast();
  const nav = useNav();
  const [code, setCode] = useState<PairingCode | null>(null);
  const [status, setStatus] = useState<PairingHostStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const finished = useRef(false);
  const current = useRef<PairingCode | null>(null);

  const start = useCallback(() => {
    setError(null);
    setStatus(null);
    finished.current = false;
    app.actions.call('pairingStart').then(
      (p) => {
        current.current = p;
        setCode(p);
        setStatus({ state: 'waiting' });
      },
      (e: unknown) => setError(errorText(e)),
    );
  }, [app.actions]);

  useEffect(() => {
    start();
    return () => {
      const p = current.current;
      if (p && !finished.current)
        void app.actions.call('pairingCancel', { pairingId: p.pairingId }).catch(() => undefined);
    };
  }, [start, app.actions]);

  useEffect(() => {
    if (!code || !status || (status.state !== 'waiting' && status.state !== 'request')) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (status.state !== 'waiting') return;
      app.actions.call('pairingStatus', { pairingId: code.pairingId }).then(
        (next) => {
          if (next.state !== 'waiting') setStatus(next);
          if (next.state === 'failed' || next.state === 'expired') finished.current = true;
        },
        (e: unknown) => setError(errorText(e)),
      );
    }, 2000);
    return () => clearInterval(timer);
  }, [code, status, app.actions]);

  const seconds = code ? Math.max(0, Math.round((code.expiresAtMs - now) / 1000)) : 0;

  return (
    <Page title="Add a device">
      <Intro
        icon={(col) => <DevicesIcon color={col} size={26} />}
        title="Show this code on the new device"
        body="On the new phone or browser, log in, then type this code when it asks for a pairing code. You approve it here."
      />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!code ? (
        <Spinner />
      ) : status?.state === 'approved' ? (
        <Card>
          <View style={s.done}>
            <CheckIcon color={c.success} size={36} />
          </View>
          <T v="subheading" center>
            Device added
          </T>
          <T v="small" ink="muted" center>
            It now has your vault and syncs with this phone.
          </T>
          <Button title="Done" onPress={() => nav.pop()} />
        </Card>
      ) : status?.state === 'request' ? (
        <Card testID="pairing-request">
          <T v="subheading">A new device wants to join</T>
          <T v="small" ink="secondary">
            {PLATFORM_NAMES[status.platform as DeviceView['platform']] ?? status.platform} asked to
            be added {relativeTime(status.requestedAtMs)}. Approve only if you started this on a
            device you hold.
          </T>
          <Button
            testID="pairing-approve"
            title="Approve"
            onPress={() => {
              app.actions.call('pairingApprove', { pairingId: code.pairingId }).then(
                () => {
                  finished.current = true;
                  setStatus({ state: 'approved' });
                  toast('Device approved');
                },
                (e: unknown) => setError(errorText(e)),
              );
            }}
          />
          <Button
            testID="pairing-deny"
            title="Deny"
            kind="secondary"
            onPress={() => {
              finished.current = true;
              void app.actions
                .call('pairingCancel', { pairingId: code.pairingId })
                .catch(() => undefined);
              nav.pop();
            }}
          />
        </Card>
      ) : status?.state === 'failed' || status?.state === 'expired' || seconds === 0 ? (
        <Card>
          <Banner tone={status?.state === 'failed' ? 'danger' : 'caution'}>
            {status?.state === 'failed'
              ? 'A request arrived that did not come from the device you are pairing. Nothing was shared.'
              : 'This code expired.'}
          </Banner>
          <Button title="Show a new code" onPress={start} />
        </Card>
      ) : (
        <Card>
          <View style={s.codeBox}>
            <T v="monoLarge" center testID="pairing-host-code" selectable>
              {code.code}
            </T>
          </View>
          <HStack gap={space.sm} style={s.center}>
            <View style={[s.dot, { backgroundColor: c.success }]} />
            <T v="caption" ink="muted">
              Waiting for the device · expires in {Math.floor(seconds / 60)}:
              {String(seconds % 60).padStart(2, '0')}
            </T>
          </HStack>
          <Button
            title="Copy code"
            kind="secondary"
            icon={(col) => <CopyIcon color={col} size={18} />}
            onPress={() => {
              clipboard.copy(code.code);
              toast('Code copied · clears in 30 s');
            }}
          />
        </Card>
      )}
    </Page>
  );
}

// ---- Activity ----

const WATCH = new Set([
  'login_failed',
  'refresh_reuse',
  'recovery_started',
  'recovery_failed',
  'pairing_mac_failed',
  'integrity_warning_reported',
]);

function describe(e: ActivityEvent): string {
  switch (e.type) {
    case 'login_succeeded':
      return e.details.newDevice === true ? 'Signed in on a new device' : 'Signed in';
    case 'login_failed':
      return 'Failed sign-in attempt';
    case 'session_revoked':
      return 'A session was signed out';
    case 'refresh_reuse':
      return 'A reused sign-in token was refused, and its session ended';
    case 'password_changed':
      return 'Master password changed';
    case 'recovery_started':
      return 'The Recovery Kit was used to start a recovery';
    case 'recovery_failed':
      return 'Failed Recovery Kit attempt';
    case 'recovery_completed':
      return 'Recovery completed';
    case 'recovery_key_rotated':
      return 'New Recovery Kit made';
    case 'secret_key_rotated':
      return 'Secret Key replaced';
    case 'device_pairing_requested':
      return 'A device asked to be added';
    case 'device_enrolled':
      return 'A device was added';
    case 'device_revoked':
      return e.details.reason === 'lost' ? 'A device was removed as lost' : 'A device was removed';
    case 'pairing_mac_failed':
      return 'A pairing request failed its check and was cancelled';
    case 'vault_reset':
      return 'The vault was reset';
    case 'bootstrap_used':
      return 'Account created';
    case 'bootstrap_failed':
      return 'Failed setup attempt';
    case 'integrity_warning_reported':
      return "A device found data that didn't pass Ruvee's checks";
    default:
      return e.type;
  }
}

export function ActivityScreen({ app }: { app: VaultApp }) {
  const [events, setEvents] = useState<readonly ActivityEvent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (from?: string) => {
      setBusy(true);
      app.actions.call('activity', from ? { cursor: from } : {}).then(
        (page) => {
          setEvents((old) => (from ? [...(old ?? []), ...page.events] : page.events));
          setCursor(page.nextCursor);
          setBusy(false);
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    },
    [app.actions],
  );
  useEffect(() => load(), [load]);

  return (
    <Page
      title="Account activity"
      refresh={{ refreshing: busy && events !== null, onRefresh: () => load() }}
    >
      <T v="small" ink="muted">
        What happened on your account, as the server recorded it. Anything you don't recognise is
        worth a closer look.
      </T>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {events === null ? (
        <Spinner />
      ) : events.length === 0 ? (
        <EmptyState icon={(col) => <ShieldIcon color={col} size={28} />} title="No activity yet" />
      ) : (
        <Section>
          {events.map((e) => (
            <Row
              key={e.id}
              title={describe(e)}
              subtitle={[
                dateTimeLabel(e.atMs),
                e.device === 'this_device'
                  ? 'this phone'
                  : e.device === 'other'
                    ? 'another device'
                    : null,
                e.ip,
              ]
                .filter(Boolean)
                .join(' · ')}
              tint={WATCH.has(e.type) ? 'caution' : 'neutral'}
              icon={(col) =>
                WATCH.has(e.type) ? (
                  <AlertIcon color={col} size={18} />
                ) : (
                  <CheckIcon color={col} size={18} />
                )
              }
            />
          ))}
        </Section>
      )}
      {cursor ? (
        <Button title="Show older" kind="secondary" busy={busy} onPress={() => load(cursor)} />
      ) : null}
    </Page>
  );
}

// ---- Change master password ----

export function ChangePasswordScreen({
  app,
  onChanged,
}: {
  app: VaultApp;
  /** After a change: the biometric unlock re-protects the new password. */
  onChanged: (newPassword: string) => Promise<void>;
}) {
  const nav = useNav();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = checkMasterPassword(next);

  const submit = () => {
    setError(null);
    if (!check.ok) {
      setError(
        check.problem === 'too_long'
          ? 'That password is too long.'
          : 'Use at least 12 characters. A few random words work well.',
      );
      return;
    }
    if (next !== confirm) {
      setError("The new passwords don't match.");
      return;
    }
    setBusy(true);
    setTimeout(() => {
      app.actions.call('changePassword', { currentPassword: current, newPassword: next }).then(
        async () => {
          await onChanged(next).catch(() => undefined);
          setCurrent('');
          setNext('');
          setConfirm('');
          toast('Master password changed');
          nav.pop();
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    }, 50);
  };

  return (
    <Page
      title="Master password"
      footer={
        <Button
          testID="password-submit"
          title="Change master password"
          busy={busy}
          disabled={!current || !next || !confirm}
          onPress={submit}
          size="lg"
        />
      }
    >
      <Intro
        icon={(col) => <ShieldIcon color={col} size={26} />}
        title="Change master password"
        body="Your keys stay the same; only the password that opens them changes. Your other devices sign in again with the new one."
      />
      <Card>
        <Field
          label="Current master password"
          testID="password-current"
          value={current}
          onChangeText={setCurrent}
          secure
          autoCapitalize="none"
        />
        <Field
          label="New master password"
          testID="password-new"
          value={next}
          onChangeText={setNext}
          secure
          autoCapitalize="none"
          hint={next ? <StrengthMeter strength={check.strength} /> : 'At least 12 characters.'}
        />
        <Field
          label="Type it again"
          testID="password-confirm"
          value={confirm}
          onChangeText={setConfirm}
          secure
          autoCapitalize="none"
        />
      </Card>
      {error ? (
        <Banner tone="danger" testID="password-error">
          {error}
        </Banner>
      ) : null}
    </Page>
  );
}

// ---- Recovery Kit ----

export function RecoveryKitScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const nav = useNav();
  const toast = useToast();
  const [kit, setKit] = useState<RecoveryKitView | null>(null);
  const [saved, setSaved] = useState(false);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);

  useEffect(
    () => () => {
      if (pending.current) void app.actions.call('kitRotateCancel').catch(() => undefined);
    },
    [app.actions],
  );

  const begin = () => {
    setError(null);
    app.actions.call('kitRotateBegin').then(
      (k) => {
        pending.current = true;
        setKit(k);
      },
      (e: unknown) => setError(errorText(e)),
    );
  };

  const finish = () => {
    setBusy(true);
    setError(null);
    setTimeout(() => {
      app.actions
        .call('kitRotateVerify', { recoveryKey: typed })
        .then(() => app.actions.call('kitRotateFinish', { password }))
        .then(
          () => {
            pending.current = false;
            setKit(null);
            toast('New Recovery Kit is active');
            nav.pop();
          },
          (e: unknown) => {
            setError(errorText(e));
            setBusy(false);
          },
        );
    }, 50);
  };

  return (
    <Page title="Recovery Kit">
      <Intro
        icon={(col) => <ShieldIcon color={col} size={26} />}
        title="Make a new Recovery Kit"
        body="The Recovery Kit gets you back in if you forget your master password. A new one replaces the old one, which stops working with this server. Old encrypted backups still open with the kit they were made with."
      />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!kit ? (
        <Button testID="kit-begin" title="Make a new Recovery Kit" onPress={begin} size="lg" />
      ) : !saved ? (
        <Card>
          <T v="label" ink="muted">
            YOUR NEW RECOVERY KEY
          </T>
          <View style={s.codeBox}>
            <T v="mono" center testID="kit-key" selectable>
              {grouped(kit.recoveryKey)}
            </T>
          </View>
          <T v="small" ink="secondary">
            Write it down or store it somewhere only you can reach, away from this phone. Anyone
            with it and your Secret Key can reset your password.
          </T>
          <Button
            title="Copy Recovery Key"
            kind="secondary"
            icon={(col) => <CopyIcon color={col} size={18} />}
            onPress={() => {
              clipboard.copy(kit.recoveryKey);
              toast('Recovery Key copied · clears in 30 s');
            }}
          />
          <Button testID="kit-saved" title="I've saved it" onPress={() => setSaved(true)} />
        </Card>
      ) : (
        <Card>
          <T v="small" ink="secondary">
            Type the Recovery Key back from where you saved it, then confirm with your master
            password.
          </T>
          <Field
            label="Recovery Key"
            testID="kit-typed"
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            mono
          />
          <Field
            label="Master password"
            testID="kit-password"
            value={password}
            onChangeText={setPassword}
            secure
            autoCapitalize="none"
          />
          <Button
            testID="kit-finish"
            title="Activate the new kit"
            busy={busy}
            disabled={!typed || !password}
            onPress={finish}
          />
          <Button title="Show the key again" kind="ghost" onPress={() => setSaved(false)} />
        </Card>
      )}
    </Page>
  );
}

// ---- Secret Key ----

export function SecretKeyScreen({ app }: { app: VaultApp }) {
  const nav = useNav();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Page
      title="Secret Key"
      footer={
        <Button
          testID="secret-key-submit"
          title="Replace Secret Key"
          kind="danger"
          busy={busy}
          disabled={!password}
          onPress={() => {
            setBusy(true);
            setError(null);
            setTimeout(() => {
              app.actions.call('rotateSecretKey', { password }).then(
                () => {
                  toast('Secret Key replaced');
                  nav.pop();
                },
                (e: unknown) => {
                  setError(errorText(e));
                  setBusy(false);
                },
              );
            }, 50);
          }}
          size="lg"
        />
      }
    >
      <Intro
        icon={(col) => <PhoneIcon color={col} size={26} />}
        title="Replace your Secret Key"
        body="Your Secret Key never leaves your devices; with your password it opens your vault. Replace it if you think a device or a backup of it was exposed. Your other devices move to the new key the next time you unlock them."
      />
      <Field
        label="Master password"
        testID="secret-key-password"
        value={password}
        onChangeText={setPassword}
        secure
        autoCapitalize="none"
      />
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Page>
  );
}

// ---- Export ----

export function ExportScreen({ app }: { app: VaultApp }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  return (
    <Page
      title="Encrypted backup"
      footer={
        <Button
          testID="export-submit"
          title="Choose where to save"
          busy={busy}
          disabled={!password || !recoveryKey}
          icon={(col) => <DownloadIcon color={col} size={18} />}
          onPress={() => {
            setBusy(true);
            setError(null);
            setTimeout(() => {
              app.actions
                .call('exportVault', { password, recoveryKey })
                .then(async (file) => {
                  setPassword('');
                  setRecoveryKey('');
                  // The system file dialog is another app: keep the vault open while it shows.
                  app.actions.holdLockForSystemDialog();
                  const saved = await documents.save(
                    file.fileName,
                    'application/octet-stream',
                    file.text,
                  );
                  setBusy(false);
                  if (saved) {
                    setDone(file.fileName);
                    toast('Backup saved');
                  }
                })
                .catch((e: unknown) => {
                  setError(errorText(e));
                  setBusy(false);
                });
            }, 50);
          }}
          size="lg"
        />
      }
    >
      <Intro
        icon={(col) => <DownloadIcon color={col} size={26} />}
        title="Export an encrypted backup"
        body="A file of everything synced in your vault, encrypted so that only your Recovery Key opens it. Changes still waiting to sync are not included."
      />
      {done ? (
        <Banner tone="success" title="Saved">
          {done} is saved where you chose. Keep it with your Recovery Kit, not on this phone only.
        </Banner>
      ) : null}
      <Card>
        <Field
          label="Master password"
          testID="export-password"
          value={password}
          onChangeText={setPassword}
          secure
          autoCapitalize="none"
        />
        <Field
          label="Recovery Key"
          testID="export-recovery-key"
          value={recoveryKey}
          onChangeText={setRecoveryKey}
          autoCapitalize="characters"
          mono
          secure
        />
      </Card>
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Page>
  );
}

// ---- Erase this phone ----

export function EraseScreen({ app }: { app: VaultApp }) {
  const [state, setState] = useState<LocalStateView | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    app.actions.call('localState').then(setState, (e: unknown) => setError(errorText(e)));
  }, [app.actions]);

  const unsynced = state ? state.pending + state.conflicts : 0;
  return (
    <Page
      title="Erase this phone"
      footer={
        <Button
          testID="erase-confirm"
          title="Erase this phone"
          kind="danger"
          busy={busy}
          disabled={!state || typed.trim().toLowerCase() !== 'erase'}
          onPress={() => {
            if (!state) return;
            setBusy(true);
            app.actions.eraseDevice(state.pending, state.conflicts).catch((e: unknown) => {
              setError(errorText(e));
              setBusy(false);
            });
          }}
          size="lg"
        />
      }
    >
      <Intro
        icon={(col) => <TrashIcon color={col} size={26} />}
        title="Erase Ruvee from this phone"
        body="Deletes this phone's encrypted copy and its keys. Your account and your other devices are not touched; you can add this phone again later."
      />
      {state && unsynced > 0 ? (
        <Banner tone="danger" title="Unsynced changes will be lost">
          {plural(state.pending, 'change')} waiting to sync and{' '}
          {plural(state.conflicts, 'conflict')} exist only on this phone. Sync first if you can.
        </Banner>
      ) : state ? (
        <Banner tone="success">Everything on this phone is synced.</Banner>
      ) : null}
      <Field
        label='Type "erase" to confirm'
        testID="erase-typed"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="none"
      />
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Page>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    intro: { gap: space.sm, paddingBottom: space.sm },
    introIcon: {
      width: 56,
      height: 56,
      borderRadius: 18,
      backgroundColor: c.brandTint,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: space.xs,
    },
    codeBox: {
      backgroundColor: c.subtle,
      borderRadius: radius.control,
      paddingHorizontal: space.lg,
      paddingVertical: space.xl,
    },
    center: { justifyContent: 'center' },
    dot: { width: 7, height: 7, borderRadius: 4 },
    done: {
      alignSelf: 'center',
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: c.successWash,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
