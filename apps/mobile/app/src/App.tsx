import { useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LogoMark } from './ui/icons';
import { ToastProvider } from './ui/kit';
import { Navigator, type Route } from './ui/nav';
import {
  ActivityScreen,
  AddDeviceScreen,
  ChangePasswordScreen,
  DevicesScreen,
  EraseScreen,
  ExportScreen,
  RecoveryKitScreen,
  SecretKeyScreen,
} from './ui/screens/Account';
import { EditScreen } from './ui/screens/Edit';
import { GeneratorScreen } from './ui/screens/Generator';
import { ItemScreen } from './ui/screens/Item';
import {
  FatalScreen,
  PairScreen,
  RevokedScreen,
  ServerScreen,
  SignInScreen,
  UnlockScreen,
} from './ui/screens/Onboarding';
import { useAutofillStatus } from './platform/autofill';
import {
  AutofillScreen,
  BiometricOffer,
  BiometricsScreen,
  BiometricUnlock,
} from './ui/screens/Security';
import { SettingsScreen } from './ui/screens/Settings';
import { CreateAccountScreen, RecoverScreen } from './ui/screens/Setup';
import { VaultListScreen } from './ui/screens/VaultList';
import { WelcomeScreen } from './ui/screens/Welcome';
import { space, themed, type, useColors, useScheme } from './ui/theme';
import { useVaultApp, type VaultApp } from './vault/useVaultApp';

export default function App() {
  return (
    <SafeAreaProvider>
      <ToastProvider>
        <Root />
      </ToastProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const app = useVaultApp();
  const styles = useStyles();
  const scheme = useScheme();
  const [compat, setCompat] = useState(false);

  if (__DEV__ && compat) {
    const { CompatScreen } =
      require('./compat/CompatScreen') as typeof import('./compat/CompatScreen');
    return <CompatScreen onClose={() => setCompat(false)} />;
  }

  const screen = app.screen;
  const devLink = __DEV__ ? (
    <Pressable
      testID="open-compat"
      onPress={() => setCompat(true)}
      accessibilityRole="button"
      style={styles.dev}
    >
      <Text style={styles.devText}>Native compatibility checks (development)</Text>
    </Pressable>
  ) : null;
  return (
    // Any touch counts as activity for the idle lock; it never claims the responder.
    <View
      style={styles.root}
      onStartShouldSetResponderCapture={() => {
        app.actions.touched();
        return false;
      }}
    >
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      {screen.name === 'boot' ? <Splash /> : null}
      {screen.name === 'fatal' ? <FatalScreen message={screen.message} /> : null}
      {screen.name === 'welcome' ? (
        <WelcomeScreen
          onLogIn={() => app.actions.welcomeLogIn()}
          onCreate={() => app.actions.welcomeCreate()}
          {...(devLink ? { footer: <View style={styles.devOver}>{devLink}</View> } : {})}
        />
      ) : null}
      {screen.name === 'server' ? <ServerScreen app={app} /> : null}
      {screen.name === 'signin' ? <SignInScreen app={app} /> : null}
      {screen.name === 'create' ? <CreateAccountScreen app={app} /> : null}
      {screen.name === 'recover' ? <RecoverScreen app={app} username={screen.username} /> : null}
      {screen.name === 'pair' ? <PairScreen app={app} username={screen.username} /> : null}
      {screen.name === 'locked' ? (
        <UnlockScreen
          app={app}
          username={screen.username}
          {...(screen.reason ? { reason: screen.reason } : {})}
          {...(app.biometric.enabled
            ? { extra: <BiometricUnlock app={app} auto={screen.reason !== 'logout'} /> }
            : {})}
        />
      ) : null}
      {screen.name === 'vault' ? <Main app={app} /> : null}
      {screen.name === 'revoked' ? <RevokedScreen app={app} /> : null}
      {screen.name === 'server' || screen.name === 'signin' ? devLink : null}
      {/* While the app is not in front (the app switcher, a system dialog), cover the vault. */}
      {app.covered && screen.name === 'vault' ? (
        <View testID="privacy-cover" style={styles.cover}>
          <LogoMark size={64} />
        </View>
      ) : null}
    </View>
  );
}

function Main({ app }: { app: VaultApp }) {
  const [autofillStatus] = useAutofillStatus();
  const extras = {
    biometricLabel: app.biometric.enabled
      ? 'On'
      : app.biometric.availability === 'available'
        ? 'Off'
        : 'Not set up',
    autofillLabel: !autofillStatus.supported
      ? 'Not available'
      : autofillStatus.enabled
        ? 'On'
        : 'Off',
  };
  return (
    <>
      <Navigator
        render={(route: Route) => {
          switch (route.name) {
            case 'vault':
              return <VaultListScreen app={app} />;
            case 'item':
              return <ItemScreen app={app} id={route.id} />;
            case 'edit':
              return <EditScreen app={app} draft={route.draft} />;
            case 'generator':
              return <GeneratorScreen />;
            case 'settings':
              return (
                <SettingsScreen
                  app={app}
                  extras={{ biometricLabel: 'Off', autofillLabel: 'Off' }}
                />
              );
            case 'devices':
              return <DevicesScreen app={app} />;
            case 'addDevice':
              return <AddDeviceScreen app={app} />;
            case 'activity':
              return <ActivityScreen app={app} />;
            case 'changePassword':
              return (
                <ChangePasswordScreen
                  app={app}
                  onChanged={(next) => app.actions.passwordChanged(next)}
                />
              );
            case 'recoveryKit':
              return <RecoveryKitScreen app={app} />;
            case 'secretKey':
              return <SecretKeyScreen app={app} />;
            case 'export':
              return <ExportScreen app={app} />;
            case 'erase':
              return <EraseScreen app={app} />;
            case 'biometrics':
              return <BiometricsScreen app={app} />;
            case 'autofill':
              return <AutofillScreen app={app} />;
          }
        }}
      />
      <BiometricOffer app={app} />
    </>
  );
}

function Splash() {
  const c = useColors();
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: c.canvas, alignItems: 'center', justifyContent: 'center' },
      ]}
    >
      <LogoMark size={72} />
    </View>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.canvas },
    dev: {
      padding: space.lg,
      paddingBottom: space.xxl,
      alignItems: 'center',
      backgroundColor: c.canvas,
    },
    devOver: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    devText: { ...type.caption, color: c.inkMuted },
    cover: {
      ...StyleSheet.absoluteFill,
      backgroundColor: c.canvas,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
