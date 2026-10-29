import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { parseServerOrigin } from '../../platform/server-url';
import { UiError, type LockReason, type VaultApp } from '../../vault/useVaultApp';
import { errorText } from '../format';
import { GlobeIcon, LockIcon, LogoMark, PhoneIcon } from '../icons';
import { Banner, Button, Card, Field, HStack, Link, Screen, Stack, T, TopBar } from '../kit';
import { messageFor } from '../messages';
import { radius, space, themed, useColors } from '../theme';

/** Let the spinner render before work that blocks this thread (OPAQUE's key stretching). */
function soon(run: () => void) {
  setTimeout(run, 50);
}

function Hero({ title, body }: { title: string; body: string }) {
  const s = useStyles();
  return (
    <View style={s.hero}>
      <HStack gap={10}>
        <LogoMark size={36} />
        <T v="heading" style={s.wordmark}>
          ruvee
        </T>
      </HStack>
      <T v="display" header>
        {title}
      </T>
      <T v="body" ink="muted">
        {body}
      </T>
    </View>
  );
}

function Feature({ icon, text }: { icon: (color: string) => React.ReactNode; text: string }) {
  const s = useStyles();
  const c = useColors();
  return (
    <HStack gap={space.md}>
      <View style={s.featureIcon}>{icon(c.brandText)}</View>
      <T v="small" ink="secondary" style={s.fill}>
        {text}
      </T>
    </HStack>
  );
}

export function ServerScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = () => {
    const parsed = parseServerOrigin(value, __DEV__);
    if ('problem' in parsed) {
      setError(
        parsed.problem === 'insecure'
          ? 'Use an https:// address. Plain http is allowed only for this device itself in development builds.'
          : 'Enter the address of your Ruvee server, like https://vault.example.com.',
      );
      return;
    }
    setBusy(true);
    setError(null);
    app.actions.setServer(parsed.origin).catch((e: unknown) => {
      setError(errorText(e));
      setBusy(false);
    });
  };
  return (
    <Screen
      header={
        <TopBar
          onBack={() => app.actions.showWelcome()}
          backTestID="server-back"
          backLabel="Back"
        />
      }
    >
      <View style={s.serverHead}>
        <T v="title" header>
          Your Ruvee server
        </T>
        <T v="body" ink="muted">
          Enter the address of the server you use in your browser. This phone talks only to it.
        </T>
      </View>
      <Card>
        <Field
          label="Server address"
          testID="server-url"
          value={value}
          onChangeText={setValue}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="https://vault.example.com"
          onSubmitEditing={submit}
          returnKeyType="go"
        />
        {error ? (
          <Banner tone="danger" testID="server-error">
            {error}
          </Banner>
        ) : null}
        <Button title="Continue" testID="server-continue" busy={busy} onPress={submit} size="lg" />
      </Card>
      <Feature
        icon={(c) => <PhoneIcon color={c} size={20} />}
        text="Add this phone from a device you already use. No password is sent to the server."
      />
      <Banner tone="caution">
        Development build. Use synthetic data only; never store real passwords.
      </Banner>
    </Screen>
  );
}

export function SignInScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = () => {
    if (!username || !password) return;
    setBusy(true);
    setError(null);
    soon(() => {
      app.actions.signIn(username, password).then(
        () => {
          setPassword('');
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    });
  };
  return (
    <Screen>
      <Hero
        title="Log in"
        body="This phone becomes a new device on your account. You approve it from a device you already use."
      />
      <View style={s.serverChip}>
        <GlobeIcon color={c.brandText} size={18} />
        <T v="smallStrong" ink="secondary" numberOfLines={1} style={s.fill}>
          {app.origin ?? 'your server'}
        </T>
        <Link
          title="Change"
          testID="signin-change-server"
          onPress={() => void app.actions.changeServer()}
        />
      </View>
      <Card>
        <Field
          label="Username"
          testID="signin-username"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoComplete="username"
          returnKeyType="next"
        />
        <Field
          label="Master password"
          testID="signin-password"
          value={password}
          onChangeText={setPassword}
          secure
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          onSubmitEditing={submit}
          returnKeyType="go"
        />
        {error ? (
          <Banner tone="danger" testID="signin-error">
            {error}
          </Banner>
        ) : null}
        <Button
          title="Log in"
          testID="signin-submit"
          busy={busy}
          onPress={submit}
          disabled={!username || !password}
          size="lg"
        />
      </Card>
      <View style={s.links}>
        <Link
          title="New to Ruvee? Create an account"
          testID="signin-create"
          onPress={() => app.actions.showCreate()}
        />
        <Link
          title="Forgot your master password? Use your Recovery Kit"
          testID="signin-recover"
          onPress={() => app.actions.showRecover()}
        />
      </View>
    </Screen>
  );
}

function Step({ n, text, done = false }: { n: number; text: string; done?: boolean }) {
  const s = useStyles();
  return (
    <HStack gap={space.md} center={false}>
      <View style={[s.step, done && s.stepDone]}>
        <T v="label" ink={done ? 'onBrand' : 'brand'}>
          {String(n)}
        </T>
      </View>
      <T v="small" ink="secondary" style={s.fill}>
        {text}
      </T>
    </HStack>
  );
}

function Pulse() {
  const s = useStyles();
  const scale = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let reduce = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      reduce = on;
      if (on) loop.stop();
    });
    const loop = Animated.loop(
      Animated.timing(scale, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    if (!reduce) loop.start();
    return () => loop.stop();
  }, [scale]);
  return (
    <View style={s.pulseBox}>
      <Animated.View
        style={[
          s.pulseRing,
          {
            opacity: scale.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
            transform: [
              { scale: scale.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.6] }) },
            ],
          },
        ]}
      />
      <LogoMark size={56} />
    </View>
  );
}

export function PairScreen({ app, username }: { app: VaultApp; username: string }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    app.actions.needsPairingPassword().then(setNeedsPassword, () => {
      setNeedsPassword(true);
    });
    return () => {
      alive.current = false;
    };
  }, [app.actions]);

  useEffect(() => {
    if (!waiting) return;
    let timer: ReturnType<typeof setTimeout>;
    const poll = () => {
      app.actions.pairingStep().then(
        (done) => {
          if (!done && alive.current) timer = setTimeout(poll, 2000);
        },
        (e: unknown) => {
          if (!alive.current) return;
          setWaiting(false);
          setError(errorText(e));
        },
      );
    };
    poll();
    return () => {
      clearTimeout(timer);
    };
  }, [waiting, app.actions]);

  const submit = () => {
    setBusy(true);
    setError(null);
    soon(() => {
      app.actions.joinPairing(code.trim(), needsPassword ? password : undefined).then(
        () => {
          setPassword('');
          setBusy(false);
          setWaiting(true);
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    });
  };

  return (
    <Screen>
      <Hero
        title="Add this phone"
        body={`Signed in as ${username}. One more step: approve this phone from a device you already use.`}
      />
      {waiting ? (
        <Card>
          <Pulse />
          <T v="subheading" center testID="pair-waiting">
            Waiting for approval on your other device…
          </T>
          <T v="small" ink="muted" center>
            Approve “a new Android device” there. This screen opens your vault by itself.
          </T>
        </Card>
      ) : (
        <>
          <Card>
            <Step
              n={1}
              text="On a device you already use, open Devices and choose “Add a device”."
            />
            <Step n={2} text="Type the pairing code it shows into the field below." />
            <Step n={3} text="Approve this phone there when it asks." />
          </Card>
          <Card>
            <Field
              label="Pairing code"
              testID="pair-code"
              value={code}
              onChangeText={setCode}
              autoCapitalize="characters"
              placeholder="PC1-…"
              mono
            />
            {needsPassword ? (
              <Field
                label="Master password"
                testID="pair-password"
                value={password}
                onChangeText={setPassword}
                secure
                autoCapitalize="none"
              />
            ) : null}
            <Button
              title="Add this phone"
              testID="pair-submit"
              busy={busy}
              onPress={submit}
              disabled={!code}
              size="lg"
            />
          </Card>
        </>
      )}
      {error ? (
        <Banner tone="danger" testID="pair-error">
          {error}
        </Banner>
      ) : null}
    </Screen>
  );
}

const LOCK_REASON: Record<LockReason, string> = {
  manual: 'Locked.',
  background: 'Locked when Ruvee left the screen.',
  idle: 'Locked after a while without activity.',
  session_expired: 'Your session ended. Unlock again to continue.',
  logout: 'Logged out of the server. Your encrypted copy stays on this device.',
};

export function UnlockScreen({
  app,
  username,
  reason,
  extra,
}: {
  app: VaultApp;
  username: string;
  reason?: LockReason;
  /** Shown under the password (the biometric button). */
  extra?: React.ReactNode;
}) {
  const s = useStyles();
  const c = useColors();
  const [password, setPassword] = useState('');
  const [previous, setPrevious] = useState('');
  const [needsPrevious, setNeedsPrevious] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = () => {
    if (!password) return;
    setBusy(true);
    setError(null);
    soon(() => {
      app.actions.unlock(password, needsPrevious ? previous : undefined).then(
        () => {
          setPassword('');
          setPrevious('');
        },
        (e: unknown) => {
          if (e instanceof UiError && e.code === 'previous_password_required')
            setNeedsPrevious(true);
          setError(errorText(e));
          setBusy(false);
        },
      );
    });
  };
  return (
    <Screen>
      <View style={s.unlockHead}>
        <View style={s.lockBadge}>
          <LockIcon color={c.onBrand} size={30} />
        </View>
        <T v="title" center header>
          Unlock Ruvee
        </T>
        <View style={s.userPill}>
          <View style={s.userInitial}>
            <T v="label" ink="brand">
              {username.charAt(0).toUpperCase() || '?'}
            </T>
          </View>
          <T v="smallStrong" ink="secondary">
            {username}
          </T>
        </View>
        {reason ? (
          <T v="small" ink="muted" center testID="lock-reason">
            {LOCK_REASON[reason]}
          </T>
        ) : null}
      </View>
      <Card>
        <Field
          label="Master password"
          testID="unlock-password"
          value={password}
          onChangeText={setPassword}
          secure
          autoCapitalize="none"
          textContentType="password"
          autoComplete="current-password"
          onSubmitEditing={submit}
          returnKeyType="go"
        />
        {needsPrevious ? (
          <Field
            label="Previous master password"
            testID="unlock-previous-password"
            value={previous}
            onChangeText={setPrevious}
            secure
            autoCapitalize="none"
          />
        ) : null}
        {error ? (
          <Banner tone="danger" testID="unlock-error">
            {error}
          </Banner>
        ) : null}
        <Button
          title="Unlock"
          testID="unlock-submit"
          busy={busy}
          onPress={submit}
          disabled={!password}
          size="lg"
        />
        {extra}
      </Card>
      <View style={s.links}>
        <Link
          title="Forgot your master password? Use your Recovery Kit"
          testID="unlock-recover"
          onPress={() => app.actions.showRecover(username)}
        />
      </View>
    </Screen>
  );
}

export function RevokedScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  return (
    <Screen>
      <View style={s.unlockHead}>
        <View style={[s.lockBadge, { backgroundColor: c.danger }]}>
          <PhoneIcon color={c.onBrand} size={30} />
        </View>
        <T v="title" center header>
          This phone was removed
        </T>
        <T v="body" ink="muted" center>
          {messageFor('device_revoked')}
        </T>
      </View>
      <Button
        title="Set up again"
        testID="revoked-start-again"
        onPress={() => app.actions.startAgain()}
        size="lg"
      />
    </Screen>
  );
}

export function FatalScreen({ message }: { message: string }) {
  return (
    <Screen>
      <Hero title="Ruvee can't start" body="Nothing was opened or changed." />
      <Banner tone="danger" testID="fatal">
        A safety check failed ({message}). Reinstall the app or contact the person who runs your
        server.
      </Banner>
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    serverHead: { gap: space.sm, paddingTop: space.md, paddingBottom: space.xs },
    hero: { gap: space.md, paddingTop: space.xxl, paddingBottom: space.sm },
    wordmark: { letterSpacing: -0.5 },
    featureIcon: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: c.brandTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    serverChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      backgroundColor: c.brandWash,
      borderColor: c.brandLine,
      borderWidth: 1,
      borderRadius: radius.pill,
      paddingHorizontal: space.lg,
      paddingVertical: 10,
    },
    step: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: c.brandSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepDone: { backgroundColor: c.brand },
    pulseBox: {
      alignSelf: 'center',
      width: 110,
      height: 110,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pulseRing: {
      position: 'absolute',
      width: 110,
      height: 110,
      borderRadius: 55,
      backgroundColor: c.brand,
    },
    unlockHead: {
      alignItems: 'center',
      gap: space.md,
      paddingTop: space.xxxl,
      paddingBottom: space.md,
    },
    lockBadge: {
      width: 72,
      height: 72,
      borderRadius: 24,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: c.brand,
      shadowOpacity: 0.4,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    userPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      backgroundColor: c.surface,
      borderColor: c.line,
      borderWidth: 1,
      borderRadius: radius.pill,
      paddingLeft: 4,
      paddingRight: space.lg,
      paddingVertical: 4,
    },
    links: { alignItems: 'center', gap: space.lg, paddingTop: space.sm },
    userInitial: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: c.brandSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
