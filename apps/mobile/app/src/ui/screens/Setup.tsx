import { checkMasterPassword, type RecoveryKitView } from '@ruvee/vault';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { clipboard } from '../../platform/clipboard';
import type { VaultApp } from '../../vault/useVaultApp';
import { errorText, grouped } from '../format';
import { CopyIcon, ShieldIcon } from '../icons';
import { Banner, Button, Card, Field, Screen, StrengthMeter, T, TopBar, useToast } from '../kit';
import { radius, space, themed, useColors } from '../theme';

/** Let the spinner render before key stretching blocks this thread. */
function soon(run: () => void) {
  setTimeout(run, 50);
}

function passwordProblem(password: string, confirm: string): string | null {
  const check = checkMasterPassword(password);
  if (!check.ok)
    return check.problem === 'too_long'
      ? 'That password is too long.'
      : 'Use at least 12 characters. A few random words work well.';
  if (password !== confirm) return "The passwords don't match.";
  return null;
}

/**
 * The Recovery Kit, shown once: the key, then typed back from where the user saved it. Nothing
 * is finished until the typed key matches (account-recovery.md §2).
 */
function KitStep({
  kit,
  onVerify,
  busy,
  error,
}: {
  kit: RecoveryKitView;
  onVerify: (typed: string) => void;
  busy: boolean;
  error: string | null;
}) {
  const s = useStyles();
  const c = useColors();
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const [typed, setTyped] = useState('');
  if (!saved)
    return (
      <>
        <View style={s.kitHead}>
          <View style={s.kitBadge}>
            <ShieldIcon color={c.onBrand} size={30} />
          </View>
          <T v="heading" header>
            Your Recovery Kit
          </T>
          <T v="body" ink="muted">
            If you forget your master password, this key and your username get you back in. Write it
            down or keep it somewhere only you can reach, away from this phone.
          </T>
        </View>
        <Card>
          <T v="label" ink="muted">
            RECOVERY KEY · {kit.username} · {kit.serverOrigin}
          </T>
          <View style={s.keyBox}>
            <T v="mono" center testID="kit-key" selectable>
              {grouped(kit.recoveryKey)}
            </T>
          </View>
          <Button
            title="Copy Recovery Key"
            kind="secondary"
            icon={(col) => <CopyIcon color={col} size={18} />}
            onPress={() => {
              clipboard.copy(kit.recoveryKey);
              toast('Recovery Key copied · clears in 30 s');
            }}
          />
          <Button
            testID="kit-saved"
            title="I've saved it"
            onPress={() => setSaved(true)}
            size="lg"
          />
        </Card>
      </>
    );
  return (
    <>
      <T v="heading" header>
        Type your Recovery Key back
      </T>
      <T v="body" ink="muted">
        From where you saved it, not from memory. This checks that the copy you keep is right.
      </T>
      <Card>
        <Field
          label="Recovery Key"
          testID="kit-typed"
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="characters"
          mono
        />
        {error ? (
          <Banner tone="danger" testID="kit-error">
            {error}
          </Banner>
        ) : null}
        <Button
          testID="kit-finish"
          title="Finish"
          busy={busy}
          disabled={!typed.trim()}
          onPress={() => onVerify(typed)}
          size="lg"
        />
        <Button title="Show the key again" kind="ghost" onPress={() => setSaved(false)} />
      </Card>
    </>
  );
}

export function CreateAccountScreen({ app }: { app: VaultApp }) {
  const [token, setToken] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [kit, setKit] = useState<RecoveryKitView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = checkMasterPassword(password);

  const begin = () => {
    const problem = passwordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    soon(() => {
      app.actions.setupBegin(token.trim(), username.trim(), password).then(
        (k) => {
          setPassword('');
          setConfirm('');
          setKit(k);
          setBusy(false);
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    });
  };

  const verify = (typed: string) => {
    setBusy(true);
    setError(null);
    app.actions
      .setupVerifyKit(typed)
      .then(() => app.actions.setupFinish())
      .catch((e: unknown) => {
        setError(errorText(e));
        setBusy(false);
      });
  };

  return (
    <Screen
      header={
        <TopBar
          title="New account"
          onBack={() => void app.actions.cancelOnboarding()}
          backTestID="create-back"
        />
      }
    >
      {kit ? (
        <KitStep kit={kit} onVerify={verify} busy={busy} error={error} />
      ) : (
        <>
          <T v="title" header>
            Create your account
          </T>
          <T v="body" ink="muted">
            The first account on {app.origin ?? 'your server'} needs a one-time setup token from the
            person who runs it. Your keys are made on this phone.
          </T>
          <Card>
            <Field
              label="Setup token"
              testID="create-token"
              value={token}
              onChangeText={setToken}
              autoCapitalize="none"
              mono
            />
            <Field
              label="Username"
              testID="create-username"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
            />
            <Field
              label="Master password"
              testID="create-password"
              value={password}
              onChangeText={setPassword}
              secure
              autoCapitalize="none"
              hint={
                password ? <StrengthMeter strength={check.strength} /> : 'At least 12 characters.'
              }
            />
            <Field
              label="Type it again"
              testID="create-confirm"
              value={confirm}
              onChangeText={setConfirm}
              secure
              autoCapitalize="none"
            />
            {error ? (
              <Banner tone="danger" testID="create-error">
                {error}
              </Banner>
            ) : null}
            <Button
              testID="create-submit"
              title="Create account"
              busy={busy}
              disabled={!token || !username || !password || !confirm}
              onPress={begin}
              size="lg"
            />
          </Card>
          <Banner tone="caution">
            Nobody can reset your master password for you. The Recovery Kit you get next is the only
            way back in if you forget it.
          </Banner>
        </>
      )}
    </Screen>
  );
}

export function RecoverScreen({ app, username: initial }: { app: VaultApp; username: string }) {
  const [step, setStep] = useState<'key' | 'password'>('key');
  const [username, setUsername] = useState(initial);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [kit, setKit] = useState<RecoveryKitView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = checkMasterPassword(password);

  const begin = () => {
    setBusy(true);
    setError(null);
    soon(() => {
      app.actions.recoveryBegin(username.trim(), recoveryKey.trim()).then(
        () => {
          setRecoveryKey('');
          setStep('password');
          setBusy(false);
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    });
  };

  const setNewPassword = () => {
    const problem = passwordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    soon(() => {
      app.actions.recoverySetPassword(password).then(
        (k) => {
          setPassword('');
          setConfirm('');
          setKit(k);
          setBusy(false);
        },
        (e: unknown) => {
          setError(errorText(e));
          setBusy(false);
        },
      );
    });
  };

  const verify = (typed: string) => {
    setBusy(true);
    setError(null);
    app.actions
      .recoveryVerifyKit(typed)
      .then(() => app.actions.recoveryFinish())
      .catch((e: unknown) => {
        setError(errorText(e));
        setBusy(false);
      });
  };

  return (
    <Screen
      header={
        <TopBar
          title="Recovery"
          onBack={() => void app.actions.cancelOnboarding()}
          backTestID="recover-back"
        />
      }
    >
      {kit ? (
        <>
          <Banner tone="success">
            Your new master password is set. A new Recovery Kit replaces the one you used: save it
            now, the old one no longer works.
          </Banner>
          <KitStep kit={kit} onVerify={verify} busy={busy} error={error} />
        </>
      ) : step === 'key' ? (
        <>
          <T v="title" header>
            Use your Recovery Kit
          </T>
          <T v="body" ink="muted">
            Your username and Recovery Key let you choose a new master password. Your other devices
            sign in again with it; this phone gets a new device key.
          </T>
          <Card>
            <Field
              label="Username"
              testID="recover-username"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
            />
            <Field
              label="Recovery Key"
              testID="recover-key"
              value={recoveryKey}
              onChangeText={setRecoveryKey}
              autoCapitalize="characters"
              mono
              secure
            />
            {error ? (
              <Banner tone="danger" testID="recover-error">
                {error}
              </Banner>
            ) : null}
            <Button
              testID="recover-submit"
              title="Continue"
              busy={busy}
              disabled={!username || !recoveryKey}
              onPress={begin}
              size="lg"
            />
          </Card>
        </>
      ) : (
        <>
          <T v="title" header>
            Choose a new master password
          </T>
          <Card>
            <Field
              label="New master password"
              testID="recover-password"
              value={password}
              onChangeText={setPassword}
              secure
              autoCapitalize="none"
              hint={
                password ? <StrengthMeter strength={check.strength} /> : 'At least 12 characters.'
              }
            />
            <Field
              label="Type it again"
              testID="recover-confirm"
              value={confirm}
              onChangeText={setConfirm}
              secure
              autoCapitalize="none"
            />
            {error ? (
              <Banner tone="danger" testID="recover-error">
                {error}
              </Banner>
            ) : null}
            <Button
              testID="recover-password-submit"
              title="Set new password"
              busy={busy}
              disabled={!password || !confirm}
              onPress={setNewPassword}
              size="lg"
            />
          </Card>
        </>
      )}
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    kitHead: { gap: space.md },
    kitBadge: {
      width: 64,
      height: 64,
      borderRadius: radius.card,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    keyBox: {
      backgroundColor: c.subtle,
      borderRadius: radius.control,
      paddingHorizontal: space.lg,
      paddingVertical: space.xl,
    },
  }),
);
