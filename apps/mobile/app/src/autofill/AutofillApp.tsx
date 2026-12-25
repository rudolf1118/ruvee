import type { ItemSummary } from '@ruvee/vault';
import { useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { autofill } from '../platform/autofill';
import { errorText, hostOf } from '../ui/format';
import { CloseIcon, KeyIcon, LogoMark, SearchIcon, WarningIcon } from '../ui/icons';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  ItemAvatar,
  Row,
  Screen,
  SearchField,
  Section,
  Sheet,
  T,
  ToastProvider,
  Toggle,
} from '../ui/kit';
import { UnlockScreen } from '../ui/screens/Onboarding';
import { BiometricUnlock } from '../ui/screens/Security';
import { space, themed, useColors, useScheme } from '../ui/theme';
import { useVaultApp, type VaultApp } from '../vault/useVaultApp';
import { matches, targetName, targetUrl, type FillTarget } from './matching';

/** The launch options AutofillActivity passes (android/.../autofill/AutofillActivity.kt). */
export interface AutofillProps {
  readonly mode: 'fill' | 'save';
  readonly packageName: string;
  readonly appLabel: string;
  readonly webDomain: string | null;
}

/**
 * The autofill screen, a second React root in the app's process: it uses the same vault
 * controller as the main screen. It unlocks if needed, then fills one login into the app that
 * asked, or saves the login the user just typed there. Leaving it locks the vault again, like
 * leaving the app.
 */
export function AutofillApp(props: AutofillProps) {
  return (
    <SafeAreaProvider>
      <ToastProvider>
        <AutofillRoot {...props} />
      </ToastProvider>
    </SafeAreaProvider>
  );
}

function AutofillRoot(props: AutofillProps) {
  const app = useVaultApp();
  const scheme = useScheme();
  const target: FillTarget = {
    packageName: props.packageName,
    webDomain: props.webDomain,
    appLabel: props.appLabel,
  };
  const screen = app.screen;
  return (
    <View style={{ flex: 1 }}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      {screen.name === 'boot' ? null : screen.name === 'locked' ? (
        <View style={{ flex: 1 }}>
          <UnlockScreen
            app={app}
            username={screen.username}
            {...(app.biometric.enabled ? { extra: <BiometricUnlock app={app} auto /> } : {})}
          />
          <CloseBar
            title={`${props.mode === 'save' ? 'Save for' : 'Fill'} ${targetName(target)}`}
          />
        </View>
      ) : screen.name === 'vault' ? (
        props.mode === 'save' ? (
          <PendingSave app={app} target={target} />
        ) : (
          <FillPicker app={app} target={target} />
        )
      ) : (
        <Screen>
          <EmptyState
            icon={() => <LogoMark size={40} />}
            title="Set up Ruvee first"
            body="Open Ruvee and add this phone to your account, then autofill can use your logins."
            action={<Button title="Close" kind="secondary" onPress={() => autofill.close()} />}
          />
        </Screen>
      )}
    </View>
  );
}

/** A floating close button over the unlock screen, which has no top bar of its own. */
function CloseBar({ title }: { title: string }) {
  const s = useStyles();
  return (
    <View style={s.closeBar} pointerEvents="box-none">
      <T v="caption" ink="muted" numberOfLines={1} style={s.fill}>
        {title}
      </T>
      <IconButton
        testID="autofill-close"
        label="Close"
        icon={(c) => <CloseIcon color={c} size={20} />}
        onPress={() => autofill.close()}
      />
    </View>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  const s = useStyles();
  return (
    <View style={s.header}>
      <View style={s.fill}>
        <T v="heading" header numberOfLines={1}>
          {title}
        </T>
        <T v="small" ink="muted" numberOfLines={2}>
          {subtitle}
        </T>
      </View>
      <IconButton
        testID="autofill-close"
        label="Close"
        icon={(c) => <CloseIcon color={c} size={20} />}
        onPress={() => autofill.close()}
      />
    </View>
  );
}

function FillPicker({ app, target }: { app: VaultApp; target: FillTarget }) {
  const s = useStyles();
  const c = useColors();
  const [query, setQuery] = useState('');
  const [confirm, setConfirm] = useState<ItemSummary | null>(null);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const logins = useMemo(
    () =>
      app.items
        .filter((i) => i.type === 'login' && !i.trashed)
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })),
    [app.items],
  );
  const suggested = logins.filter((i) => matches(i, target));
  const q = query.trim().toLowerCase();
  const others = logins.filter(
    (i) =>
      !suggested.includes(i) &&
      (!q ||
        i.title.toLowerCase().includes(q) ||
        i.subtitle.toLowerCase().includes(q) ||
        i.urls.some((u) => u.toLowerCase().includes(q))),
  );

  const fill = async (item: ItemSummary, rememberApp: boolean) => {
    const detail = await app.actions.detail(item.id);
    const password = detail.hasPassword ? await app.actions.secret(item.id) : '';
    if (rememberApp && !target.webDomain) {
      // This login is now offered to this app next time: its package becomes one of its links.
      const link = targetUrl(target);
      if (!detail.urls.includes(link) && detail.urls.length < 5)
        await app.actions.save({
          id: item.id,
          type: 'login',
          title: detail.title,
          username: detail.username,
          password,
          urls: [...detail.urls, link],
          notes: detail.notes,
          noteText: '',
          tags: detail.tags,
          favorite: detail.favorite,
        });
    }
    autofill.complete(detail.username || null, password || null);
  };

  const run = (item: ItemSummary, rememberApp: boolean) => {
    setError(null);
    fill(item, rememberApp).catch((e: unknown) => setError(errorText(e)));
  };

  const row = (item: ItemSummary, suggestedRow: boolean) => (
    <Row
      key={item.id}
      testID={`autofill-item-${item.title}`}
      title={item.title}
      subtitle={item.subtitle || (item.urls[0] ? hostOf(item.urls[0]) : '')}
      icon={() => <ItemAvatar title={item.title} kind="login" size={32} />}
      chevron={false}
      onPress={() => (suggestedRow ? run(item, false) : setConfirm(item))}
    />
  );

  return (
    <Screen>
      <Header
        title={`Fill ${targetName(target)}`}
        subtitle={
          target.webDomain
            ? `Logins saved for ${target.webDomain} come first.`
            : `Logins linked to the app ${target.packageName} come first.`
        }
      />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {suggested.length > 0 ? (
        <Section title="Suggested">{suggested.map((i) => row(i, true))}</Section>
      ) : (
        <Banner tone="info" testID="autofill-no-match">
          No login is saved for {targetName(target)} yet. Pick one below, or add it in Ruvee.
        </Banner>
      )}
      <SearchField
        testID="autofill-search"
        value={query}
        onChangeText={setQuery}
        placeholder="Search all logins"
        icon={(col) => <SearchIcon color={col} size={19} />}
      />
      {others.length > 0 ? (
        <Section title="All logins">{others.map((i) => row(i, false))}</Section>
      ) : (
        <EmptyState icon={(col) => <KeyIcon color={col} size={26} />} title="No other logins" />
      )}

      <Sheet
        visible={confirm !== null}
        onClose={() => setConfirm(null)}
        title="Fill this login here?"
      >
        <View style={s.warn}>
          <WarningIcon color={c.caution} size={22} />
          <T v="small" ink="secondary" style={s.fill}>
            “{confirm?.title ?? ''}” is saved for{' '}
            {confirm?.urls[0] ? hostOf(confirm.urls[0]) : 'another site'}, not for{' '}
            {targetName(target)}. Fill it only if you trust this app or page.
          </T>
        </View>
        {!target.webDomain ? (
          <Row
            title={`Use for ${target.appLabel} next time`}
            chevron={false}
            right={
              <Toggle
                testID="autofill-remember"
                label="Remember this app"
                value={remember}
                onValueChange={setRemember}
              />
            }
          />
        ) : null}
        <Button
          testID="autofill-confirm"
          title="Fill"
          onPress={() => {
            const item = confirm;
            setConfirm(null);
            if (item) run(item, remember);
          }}
        />
        <Button title="Cancel" kind="secondary" onPress={() => setConfirm(null)} />
      </Sheet>
    </Screen>
  );
}

/** The values to save come from the activity on request, never through the launch options. */
function PendingSave({ app, target }: { app: VaultApp; target: FillTarget }) {
  const [values, setValues] = useState<{ username: string; password: string } | null | undefined>(
    undefined,
  );
  useEffect(() => {
    void autofill.pendingSave().then(setValues);
  }, []);
  if (values === undefined) return null;
  if (values === null) {
    autofill.close();
    return null;
  }
  return (
    <SaveLogin app={app} target={target} username={values.username} password={values.password} />
  );
}

function SaveLogin({
  app,
  target,
  username,
  password,
}: {
  app: VaultApp;
  target: FillTarget;
  username: string;
  password: string;
}) {
  const existing = app.items.find(
    (i) => matches(i, target) && i.subtitle.trim() !== '' && i.subtitle === username,
  );
  const [title, setTitle] = useState(existing?.title ?? targetName(target));
  const [user, setUser] = useState(username);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (existing) {
      const detail = await app.actions.detail(existing.id);
      await app.actions.save({
        id: existing.id,
        type: 'login',
        title: title.trim() || detail.title,
        username: user,
        password,
        urls: detail.urls,
        notes: detail.notes,
        noteText: '',
        tags: detail.tags,
        favorite: detail.favorite,
      });
    } else
      await app.actions.save({
        type: 'login',
        title: title.trim() || targetName(target),
        username: user,
        password,
        urls: [targetUrl(target)],
        notes: '',
        noteText: '',
        tags: [],
        favorite: false,
      });
    autofill.close();
  };

  return (
    <Screen>
      <Header
        title={existing ? 'Update this login?' : 'Save this login?'}
        subtitle={
          existing
            ? `The password for ${existing.title} changes to the one you just used.`
            : `For ${targetName(target)}. It is encrypted on this phone before it syncs.`
        }
      />
      <Card>
        <Field
          label="Title"
          testID="autofill-save-title"
          value={title}
          onChangeText={setTitle}
          importantForAutofill="no"
        />
        <Field
          label="Username"
          testID="autofill-save-username"
          value={user}
          onChangeText={setUser}
          autoCapitalize="none"
          importantForAutofill="no"
        />
        <T v="caption" ink="muted">
          Password: {password.length} characters, as you typed it.
        </T>
      </Card>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Button
        testID="autofill-save"
        title={existing ? 'Update password' : 'Save to Ruvee'}
        busy={busy}
        size="lg"
        onPress={() => {
          setBusy(true);
          setError(null);
          save().catch((e: unknown) => {
            setError(errorText(e));
            setBusy(false);
          });
        }}
      />
      <Button title="Not now" kind="secondary" onPress={() => autofill.close()} />
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingTop: space.lg },
    closeBar: {
      position: 'absolute',
      top: 36,
      left: space.xl,
      right: space.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
    },
    warn: {
      flexDirection: 'row',
      gap: space.md,
      backgroundColor: c.cautionWash,
      borderColor: c.cautionLine,
      borderWidth: 1,
      borderRadius: 14,
      padding: space.md,
    },
  }),
);
