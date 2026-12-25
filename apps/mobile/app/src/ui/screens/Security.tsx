import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { BiometricError } from '../../platform/biometric';
import type { VaultApp } from '../../vault/useVaultApp';
import { errorText } from '../format';
import { FingerprintIcon, ShieldIcon } from '../icons';
import { Banner, Button, Card, Field, Screen, Sheet, Stack, T, TopBar, useToast } from '../kit';
import { useNav } from '../nav';
import { radius, space, themed, useColors } from '../theme';
import { AutofillScreen } from './Autofill';

export { AutofillScreen };

export function biometricText(e: unknown): string {
  if (e instanceof BiometricError)
    switch (e.reason) {
      case 'invalidated':
        return 'Biometric unlock was turned off because your biometrics or your master password changed. Unlock with your master password.';
      case 'lockout':
        return 'Too many attempts. Unlock with your master password.';
      case 'cancelled':
        return '';
      default:
        return "Biometric unlock didn't work. Unlock with your master password.";
    }
  return errorText(e);
}

const LEVELS: Record<string, string> = {
  strongbox: 'in StrongBox, a separate security chip',
  tee: 'in the secure hardware of this phone (TEE)',
  software: 'in software only: this device has no secure hardware for it',
};

/** The fingerprint button under the password; it asks once by itself when the screen opens. */
export function BiometricUnlock({ app, auto }: { app: VaultApp; auto: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);

  const run = () => {
    setBusy(true);
    setError(null);
    app.actions.unlockWithBiometric().then(
      () => setBusy(false),
      (e: unknown) => {
        setBusy(false);
        const text = biometricText(e);
        if (text) setError(text);
      },
    );
  };

  useEffect(() => {
    if (!auto || asked.current || AppState.currentState !== 'active') return;
    asked.current = true;
    run();
    // Once per screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  return (
    <Stack gap={space.sm}>
      <Button
        testID="unlock-biometric"
        title="Unlock with fingerprint"
        kind="secondary"
        busy={busy}
        icon={(c) => <FingerprintIcon color={c} size={20} />}
        onPress={run}
      />
      {error ? (
        <Banner tone="caution" testID="biometric-error">
          {error}
        </Banner>
      ) : null}
    </Stack>
  );
}

/** Once, after the first password unlock on a phone that can do it. */
export function BiometricOffer({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      visible={app.offerBiometric}
      onClose={() => void app.actions.answerBiometricOffer(false)}
      title="Unlock with your fingerprint?"
      testID="biometric-offer"
    >
      <View style={s.badge}>
        <FingerprintIcon color={c.onBrand} size={34} />
      </View>
      <T v="body" ink="secondary">
        Next time, open Ruvee with your fingerprint or face instead of typing your master password.
        Your password stays encrypted on this phone behind a key only your biometric unlocks.
      </T>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Button
        testID="biometric-offer-accept"
        title="Turn on"
        onPress={() => {
          app.actions.answerBiometricOffer(true).then(
            () => toast('Biometric unlock is on'),
            (e: unknown) => setError(biometricText(e) || null),
          );
        }}
      />
      <Button
        testID="biometric-offer-decline"
        title="Not now"
        kind="secondary"
        onPress={() => void app.actions.answerBiometricOffer(false)}
      />
    </Sheet>
  );
}

export function BiometricsScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const b = app.biometric;

  useEffect(() => {
    void app.actions.refreshBiometric();
  }, [app.actions]);

  return (
    <Screen
      header={<TopBar title="Biometric unlock" onBack={() => nav.pop()} backTestID="page-back" />}
    >
      <View style={s.head}>
        <View style={s.badge}>
          <FingerprintIcon color={c.onBrand} size={34} />
        </View>
        <T v="heading" header>
          Unlock with your fingerprint or face
        </T>
        <T v="body" ink="muted">
          Your master password is encrypted on this phone with a key that only a strong biometric
          check can use, once per unlock. Adding a new fingerprint or face destroys that key, so
          biometric unlock turns itself off. Your vault's own encryption is unchanged.
        </T>
      </View>

      {b.availability === 'none_enrolled' ? (
        <Banner tone="caution" title="No fingerprint or face set up">
          Set one up in this phone's Settings, under Security, then come back.
        </Banner>
      ) : b.availability === 'unavailable' ? (
        <Banner tone="caution">This phone has no strong biometric sensor Ruvee can use.</Banner>
      ) : b.enabled ? (
        <Card>
          <T v="subheading" testID="biometric-state">
            On
          </T>
          <T v="small" ink="secondary">
            The key is {LEVELS[b.securityLevel ?? ''] ?? 'in the Android Keystore'}.
          </T>
          <Button
            testID="biometric-disable"
            title="Turn off"
            kind="dangerSoft"
            busy={busy}
            onPress={() => {
              setBusy(true);
              app.actions.disableBiometric().then(() => {
                setBusy(false);
                toast('Biometric unlock is off');
              });
            }}
          />
        </Card>
      ) : (
        <Card>
          <T v="subheading" testID="biometric-state">
            Off
          </T>
          <Field
            label="Master password"
            testID="biometric-password"
            value={password}
            onChangeText={setPassword}
            secure
            autoCapitalize="none"
          />
          <Button
            testID="biometric-enable"
            title="Turn on"
            busy={busy}
            disabled={!password}
            onPress={() => {
              setBusy(true);
              setError(null);
              setTimeout(() => {
                app.actions.enableBiometric(password).then(
                  () => {
                    setPassword('');
                    setBusy(false);
                    toast('Biometric unlock is on');
                  },
                  (e: unknown) => {
                    setBusy(false);
                    const text = biometricText(e);
                    if (text) setError(text);
                  },
                );
              }, 50);
            }}
          />
        </Card>
      )}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <View style={s.note}>
        <ShieldIcon color={c.inkMuted} size={18} />
        <T v="caption" ink="muted" style={s.fill}>
          Logging out, erasing this phone, or this phone being removed from your account turns
          biometric unlock off.
        </T>
      </View>
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    head: { gap: space.md, paddingBottom: space.sm },
    badge: {
      width: 64,
      height: 64,
      borderRadius: radius.card,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    note: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  }),
);
