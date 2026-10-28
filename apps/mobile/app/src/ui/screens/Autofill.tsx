import { StyleSheet, View } from 'react-native';
import { autofill, useAutofillStatus } from '../../platform/autofill';
import type { VaultApp } from '../../vault/useVaultApp';
import { CheckIcon, GlobeIcon, LockIcon, PuzzleIcon, ShieldIcon } from '../icons';
import { Banner, Button, Card, HStack, Screen, Stack, T, TopBar, useToast } from '../kit';
import { useNav } from '../nav';
import { radius, space, themed, useColors } from '../theme';

function Point({ icon, text }: { icon: (color: string) => React.ReactNode; text: string }) {
  const s = useStyles();
  const c = useColors();
  return (
    <HStack gap={space.md} center={false}>
      <View style={s.pointIcon}>{icon(c.brandText)}</View>
      <T v="small" ink="secondary" style={s.fill}>
        {text}
      </T>
    </HStack>
  );
}

export function AutofillScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const [status, refresh] = useAutofillStatus();

  return (
    <Screen header={<TopBar title="Autofill" onBack={() => nav.pop()} backTestID="page-back" />}>
      <View style={s.head}>
        <View style={s.badge}>
          <PuzzleIcon color={c.onBrand} size={32} />
        </View>
        <T v="heading" header>
          Fill passwords in apps and browsers
        </T>
        <T v="body" ink="muted">
          When you tap a login field in another app, Android offers “Unlock Ruvee to fill”. You
          unlock, pick the login, and only that login goes to the app.
        </T>
      </View>

      {!status.supported ? (
        <Banner tone="caution">This phone does not support autofill services.</Banner>
      ) : status.enabled ? (
        <Card>
          <HStack gap={space.sm}>
            <CheckIcon color={c.success} size={20} />
            <T v="subheading" testID="autofill-state">
              Ruvee is your autofill service
            </T>
          </HStack>
          <Button
            testID="autofill-disable"
            title="Turn off"
            kind="dangerSoft"
            onPress={() => {
              void autofill.disable().then(() => {
                refresh();
                toast('Autofill is off');
              });
            }}
          />
        </Card>
      ) : (
        <Card>
          <T v="subheading" testID="autofill-state">
            Off
          </T>
          <T v="small" ink="secondary">
            Android asks you to confirm Ruvee as the autofill service. You come back here after.
          </T>
          <Button
            testID="autofill-enable"
            title="Use Ruvee for autofill"
            onPress={() => {
              app.actions.holdLockForSystemDialog();
              void autofill.openSettings();
            }}
          />
        </Card>
      )}

      <Stack gap={space.md}>
        <Point
          icon={(col) => <LockIcon color={col} size={18} />}
          text="Ruvee unlocks for each fill and locks again as soon as you leave it."
        />
        <Point
          icon={(col) => <ShieldIcon color={col} size={18} />}
          text="In other apps, a login is suggested only if it is linked to that exact app. A website login is never offered to an app that merely claims the same address."
        />
        <Point
          icon={(col) => <GlobeIcon color={col} size={18} />}
          text="In Chrome, also turn on Settings › Autofill services › Autofill using another service."
        />
      </Stack>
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
    pointIcon: {
      width: 32,
      height: 32,
      borderRadius: 10,
      backgroundColor: c.brandTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
