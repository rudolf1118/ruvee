import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AUTO_LOCK_CHOICES, type VaultApp } from '../../vault/useVaultApp';
import { errorText, relativeTime } from '../format';
import {
  ActivityIcon,
  DevicesIcon,
  DownloadIcon,
  FingerprintIcon,
  KeyIcon,
  LockIcon,
  LogoutIcon,
  PaletteIcon,
  PhoneIcon,
  PlusIcon,
  PuzzleIcon,
  RefreshIcon,
  ShieldIcon,
  TimerIcon,
  TrashIcon,
} from '../icons';
import { ActionSheet, Banner, Row, Screen, Section, Segmented, T, useToast } from '../kit';
import { useNav } from '../nav';
import { radius, space, themed } from '../theme';
import { SYNC_LABEL } from './VaultList';

export interface SettingsExtras {
  /** "On" or "Off", from the biometric module. */
  readonly biometricLabel: string;
  /** "On", "Off" or "Not available", from the autofill module. */
  readonly autofillLabel: string;
}

export function SettingsScreen({ app, extras }: { app: VaultApp; extras: SettingsExtras }) {
  const s = useStyles();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [choosingLock, setChoosingLock] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const sync = app.sync;

  return (
    <Screen topInset={false}>
      <View style={{ paddingTop: insets.top + space.md }}>
        <T v="title" header>
          Settings
        </T>
      </View>

      <View style={s.profile}>
        <View style={s.avatar}>
          <T v="heading" ink="onBrand">
            {app.username.charAt(0).toUpperCase() || '?'}
          </T>
        </View>
        <View style={s.fill}>
          <T v="subheading" numberOfLines={1}>
            {app.username}
          </T>
          <T v="small" ink="muted" numberOfLines={1}>
            {app.origin ?? ''}
          </T>
          <T v="caption" ink="faint" numberOfLines={1}>
            This Android phone · {sync ? SYNC_LABEL[sync.state] : 'Locked'}
          </T>
        </View>
      </View>

      {error ? <Banner tone="danger">{error}</Banner> : null}

      <Section title="Security">
        <Row
          testID="settings-biometrics"
          title="Unlock with biometrics"
          value={extras.biometricLabel}
          icon={(c) => <FingerprintIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'biometrics' })}
        />
        <Row
          testID="settings-autolock"
          title="Lock after inactivity"
          value={`${String(app.preferences.autoLockMinutes)} min`}
          icon={(c) => <TimerIcon color={c} size={18} />}
          onPress={() => setChoosingLock(true)}
        />
        <Row
          testID="settings-autofill"
          title="Autofill"
          value={extras.autofillLabel}
          icon={(c) => <PuzzleIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'autofill' })}
        />
        <Row
          testID="settings-lock"
          title="Lock now"
          icon={(c) => <LockIcon color={c} size={18} />}
          chevron={false}
          onPress={() => app.actions.lock()}
        />
      </Section>

      <Section title="Devices">
        <Row
          testID="settings-devices"
          title="Your devices"
          subtitle="See where you're signed in, sign out or remove a device"
          icon={(c) => <DevicesIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'devices' })}
        />
        <Row
          testID="settings-add-device"
          title="Add a device"
          subtitle="Show a pairing code for a new phone or browser"
          icon={(c) => <PlusIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'addDevice' })}
        />
      </Section>

      <Section title="Account">
        <Row
          testID="settings-password"
          title="Change master password"
          icon={(c) => <KeyIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'changePassword' })}
        />
        <Row
          testID="settings-recovery-kit"
          title="Recovery Kit"
          subtitle="Make a new one; the old one stops working"
          icon={(c) => <ShieldIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'recoveryKit' })}
        />
        <Row
          testID="settings-secret-key"
          title="Replace Secret Key"
          icon={(c) => <PhoneIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'secretKey' })}
        />
        <Row
          testID="settings-export"
          title="Export an encrypted backup"
          icon={(c) => <DownloadIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'export' })}
        />
        <Row
          testID="settings-activity"
          title="Account activity"
          icon={(c) => <ActivityIcon color={c} size={18} />}
          onPress={() => nav.push({ name: 'activity' })}
        />
      </Section>

      <View style={s.group}>
        <T v="eyebrow" ink="muted" style={s.groupTitle}>
          APPEARANCE
        </T>
        <View style={s.card}>
          <View style={s.cardHead}>
            <PaletteIcon color="#6d4aff" size={18} />
            <T v="bodyStrong">Theme</T>
          </View>
          <Segmented
            testID="settings-theme"
            value={app.preferences.appearance}
            onChange={(v) => void app.actions.setAppearance(v)}
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </View>
      </View>

      <Section
        title="Sync"
        footer={
          sync?.lastSyncedAtMs
            ? `Last synced ${relativeTime(sync.lastSyncedAtMs)}.`
            : 'Not synced yet on this unlock.'
        }
      >
        <Row
          testID="settings-sync"
          title={syncing ? 'Syncing…' : 'Sync now'}
          value={sync && sync.pendingCount > 0 ? `${String(sync.pendingCount)} pending` : ''}
          icon={(c) => <RefreshIcon color={c} size={18} />}
          chevron={false}
          onPress={() => {
            setSyncing(true);
            app.actions.syncNow().then(
              () => {
                setSyncing(false);
                toast('Synced');
              },
              (e: unknown) => {
                setSyncing(false);
                setError(errorText(e));
              },
            );
          }}
        />
      </Section>

      <Section
        title="This phone"
        footer="Development build: synthetic data only, not reviewed. Ruvee for Android."
      >
        <Row
          testID="vault-logout"
          title="Log out"
          subtitle="Keeps the encrypted copy; you log in again to sync"
          icon={(c) => <LogoutIcon color={c} size={18} />}
          tint="neutral"
          chevron={false}
          onPress={() => setConfirmLogout(true)}
        />
        <Row
          testID="settings-erase"
          title="Erase this phone"
          subtitle="Removes the vault and keys from this phone only"
          icon={(c) => <TrashIcon color={c} size={18} />}
          destructive
          onPress={() => nav.push({ name: 'erase' })}
        />
      </Section>

      <ActionSheet
        visible={choosingLock}
        onClose={() => setChoosingLock(false)}
        title="Lock after inactivity"
        actions={AUTO_LOCK_CHOICES.map((m) => ({
          label: `${String(m)} minute${m === 1 ? '' : 's'}${m === app.preferences.autoLockMinutes ? '  ✓' : ''}`,
          testID: `autolock-${String(m)}`,
          onPress: () => void app.actions.setAutoLock(m),
        }))}
      />
      <ActionSheet
        visible={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        title="Log out of the server?"
        actions={[
          {
            label: 'Log out',
            testID: 'logout-confirm',
            destructive: true,
            icon: (c) => <LogoutIcon color={c} size={18} />,
            onPress: () => {
              app.actions.logout().catch((e: unknown) => setError(errorText(e)));
            },
          },
        ]}
      />
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    profile: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.lg,
      backgroundColor: c.surface,
      borderColor: c.line,
      borderWidth: 1,
      borderRadius: radius.card,
      padding: space.lg,
    },
    avatar: {
      width: 56,
      height: 56,
      borderRadius: 18,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    group: { gap: space.sm },
    groupTitle: { paddingHorizontal: space.xs },
    card: {
      backgroundColor: c.surface,
      borderColor: c.line,
      borderWidth: 1,
      borderRadius: radius.card,
      padding: space.lg,
      gap: space.md,
    },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  }),
);
