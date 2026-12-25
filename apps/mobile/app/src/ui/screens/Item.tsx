import type { ConflictView, ItemDetail } from '@ruvee/vault';
import { useEffect, useState, type ReactNode } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { clipboard } from '../../platform/clipboard';
import type { VaultApp } from '../../vault/useVaultApp';
import { dateTimeLabel, errorText, hostOf } from '../format';
import {
  CopyIcon,
  ExternalIcon,
  EyeIcon,
  EyeOffIcon,
  MoreIcon,
  PencilIcon,
  RestoreIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
} from '../icons';
import {
  ActionSheet,
  Banner,
  Button,
  Card,
  HStack,
  IconButton,
  ItemAvatar,
  Screen,
  Sheet,
  Spinner,
  Stack,
  T,
  TopBar,
  useToast,
} from '../kit';
import { useNav } from '../nav';
import { radius, space, themed, type, useColors } from '../theme';

/** Digits and symbols in their own colours, so a revealed password reads unambiguously. */
export function ColoredSecret({
  value,
  testID,
  large = false,
}: {
  value: string;
  testID?: string;
  large?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      testID={testID}
      style={[large ? type.monoLarge : type.mono, { color: c.ink }]}
      selectable={false}
    >
      {[...value].map((ch, i) => (
        <Text
          key={i}
          style={
            /[0-9]/.test(ch)
              ? { color: c.digit }
              : /[A-Za-z]/.test(ch)
                ? undefined
                : { color: c.symbol }
          }
        >
          {ch}
        </Text>
      ))}
    </Text>
  );
}

function FieldBlock({
  label,
  children,
  actions,
  last = false,
}: {
  label: string;
  children: ReactNode;
  actions?: ReactNode;
  last?: boolean;
}) {
  const s = useStyles();
  return (
    <View style={[s.block, !last && s.blockDivider]}>
      <View style={s.fill}>
        <T v="label" ink="muted">
          {label}
        </T>
        <View style={s.blockValue}>{children}</View>
      </View>
      {actions ? <HStack gap={2}>{actions}</HStack> : null}
    </View>
  );
}

export function ItemScreen({ app, id }: { app: VaultApp; id: string }) {
  const s = useStyles();
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [conflict, setConflict] = useState<ConflictView | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [conflictReload, setConflictReload] = useState(0);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const summary = app.items.find((i) => i.id === id);

  useEffect(() => {
    let alive = true;
    app.actions.detail(id).then(
      (d) => {
        if (alive) setItem(d);
      },
      (e: unknown) => {
        if (alive) setError(errorText(e));
      },
    );
    if (summary?.conflict)
      app.actions.conflict(id).then(
        (v) => {
          if (alive) setConflict(v);
        },
        () => undefined,
      );
    else setConflict(null);
    return () => {
      alive = false;
    };
  }, [
    app.actions,
    id,
    summary?.conflict,
    summary?.updatedAtMs,
    summary?.trashed,
    summary?.favorite,
    conflictReload,
  ]);

  // The revealed password lives only in this screen's state and goes when it closes.
  useEffect(() => () => setSecret(null), []);

  const fail = (e: unknown) => setError(errorText(e));

  const copy = (value: string, what: string) => {
    clipboard.copy(value);
    toast(`${what} copied · clears in 30 s`);
  };

  const copyPassword = () => {
    app.actions.secret(id).then((v) => copy(v, 'Password'), fail);
  };

  const edit = async () => {
    if (!item) return;
    const password = item.type === 'login' && item.hasPassword ? await app.actions.secret(id) : '';
    nav.push({
      name: 'edit',
      draft: {
        id,
        type: item.type,
        title: item.title,
        username: item.username,
        password,
        urls: item.urls,
        notes: item.notes,
        noteText: item.noteText,
        tags: item.tags,
        favorite: item.favorite,
      },
    });
  };

  const resolve = (choice: 'mine' | 'theirs' | 'both') => {
    if (!conflict) return;
    const last = conflict.drafts <= 1;
    setConflictError(null);
    app.actions.resolveConflict(conflict, choice).then(
      () => {
        // An item can hold several drafts: the next one is loaded and shown (F-16).
        setConflict(null);
        if (last && choice === 'both') nav.pop();
        else setConflictReload((n) => n + 1);
      },
      (e: unknown) => {
        // Nothing was changed: say why, and show the versions as they are now.
        setConflictError(errorText(e));
        setConflictReload((n) => n + 1);
      },
    );
  };

  const favorite = () => {
    if (!item) return;
    app.actions.setFavorite(id, !item.favorite).then(() => {
      toast(item.favorite ? 'Removed from favorites' : 'Added to favorites');
    }, fail);
  };

  const trashed = item?.trashed ?? summary?.trashed ?? false;

  return (
    <Screen
      header={
        <TopBar
          onBack={() => nav.pop()}
          backTestID="item-back"
          backLabel="All items"
          right={
            item && !trashed ? (
              <>
                <IconButton
                  testID="item-favorite"
                  label={item.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  icon={(col) => (
                    <StarIcon
                      color={item.favorite ? c.caution : col}
                      filled={item.favorite}
                      size={22}
                    />
                  )}
                  onPress={favorite}
                />
                <IconButton
                  testID="item-edit"
                  label="Edit"
                  icon={(col) => <PencilIcon color={col} size={21} />}
                  onPress={() => void edit().catch(fail)}
                />
                <IconButton
                  testID="item-more"
                  label="More"
                  icon={(col) => <MoreIcon color={col} size={22} />}
                  onPress={() => setMenu(true)}
                />
              </>
            ) : null
          }
        />
      }
    >
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!item ? (
        <Spinner label="Decrypting…" />
      ) : (
        <>
          <View style={s.hero}>
            <ItemAvatar title={item.title} kind={item.type} size={64} />
            <View style={s.fill}>
              <T v="heading" header>
                {item.title}
              </T>
              <T v="small" ink="muted">
                {item.type === 'login'
                  ? item.urls[0]
                    ? hostOf(item.urls[0])
                    : 'Login'
                  : 'Secure note'}
              </T>
            </View>
          </View>

          {trashed ? (
            <Card>
              <Banner tone="caution" testID="trash-banner">
                This item is in the trash. Restore it to use it again, or delete it for good.
              </Banner>
              <HStack gap={space.sm}>
                <Button
                  testID="item-restore"
                  title="Restore"
                  kind="secondary"
                  style={s.fill}
                  icon={(col) => <RestoreIcon color={col} size={18} />}
                  onPress={() => {
                    app.actions.restore(id).then(() => toast('Restored'), fail);
                  }}
                />
                <Button
                  testID="item-purge"
                  title="Delete"
                  kind="dangerSoft"
                  style={s.fill}
                  icon={(col) => <TrashIcon color={col} size={18} />}
                  onPress={() => setConfirmPurge(true)}
                />
              </HStack>
            </Card>
          ) : null}

          {conflict ? (
            <Card testID="conflict-panel" style={s.conflict}>
              <T v="subheading">
                Two versions of this item
                {conflict.drafts > 1 ? ` · 1 of ${String(conflict.drafts)} kept on this phone` : ''}
              </T>
              {conflictError ? (
                <T v="small" testID="conflict-error">
                  {conflictError}
                </T>
              ) : null}
              <T v="small" ink="secondary">
                It was changed here and on another device. This phone has “
                {conflict.local?.title ?? 'deleted'}”; the other version is “
                {conflict.remote?.title ?? 'deleted'}”.
              </T>
              <Button
                title="Keep this phone's version"
                testID="conflict-mine"
                onPress={() => resolve('mine')}
              />
              <Button
                title="Keep the other version"
                testID="conflict-theirs"
                kind="secondary"
                onPress={() => resolve('theirs')}
              />
              <Button
                title="Keep both"
                testID="conflict-both"
                kind="ghost"
                onPress={() => resolve('both')}
              />
            </Card>
          ) : null}

          {item.type === 'login' ? (
            <View style={s.fields}>
              <FieldBlock
                label="Username"
                actions={
                  item.username ? (
                    <IconButton
                      testID="copy-username"
                      label="Copy username"
                      icon={(col) => <CopyIcon color={col} size={20} />}
                      onPress={() => copy(item.username, 'Username')}
                    />
                  ) : null
                }
              >
                <T v="body" testID="detail-username" selectable>
                  {item.username}
                </T>
              </FieldBlock>
              <FieldBlock
                label="Password"
                actions={
                  item.hasPassword ? (
                    <>
                      <IconButton
                        testID={secret ? 'hide-password' : 'reveal-password'}
                        label={secret ? 'Hide password' : 'Reveal password'}
                        icon={(col) =>
                          secret ? (
                            <EyeOffIcon color={col} size={20} />
                          ) : (
                            <EyeIcon color={col} size={20} />
                          )
                        }
                        onPress={() => {
                          if (secret) setSecret(null);
                          else app.actions.secret(id).then(setSecret, fail);
                        }}
                      />
                      <IconButton
                        testID="copy-password"
                        label="Copy password"
                        icon={(col) => <CopyIcon color={col} size={20} />}
                        onPress={copyPassword}
                      />
                    </>
                  ) : null
                }
              >
                {secret ? (
                  <ColoredSecret value={secret} testID="detail-password" />
                ) : (
                  <T v="mono" ink="secondary" testID="detail-password">
                    {item.hasPassword ? '•••••••••••' : ''}
                  </T>
                )}
              </FieldBlock>
              {item.urls.map((url, i) => (
                <FieldBlock
                  key={`${url}-${String(i)}`}
                  label={item.urls.length > 1 ? `Website ${String(i + 1)}` : 'Website'}
                  last={i === item.urls.length - 1 && !item.notes}
                  actions={
                    <>
                      <IconButton
                        testID={i === 0 ? 'open-url' : `open-url-${String(i)}`}
                        label="Open website"
                        icon={(col) => <ExternalIcon color={col} size={19} />}
                        onPress={() => {
                          const target = /^[a-z][a-z0-9+.-]*:\/\//i.test(url)
                            ? url
                            : `https://${url}`;
                          if (/^https?:\/\//i.test(target))
                            void Linking.openURL(target).catch(() => undefined);
                        }}
                      />
                    </>
                  }
                >
                  <T
                    v="body"
                    ink="brand"
                    testID={i === 0 ? 'detail-url' : `detail-url-${String(i)}`}
                    numberOfLines={2}
                  >
                    {url}
                  </T>
                </FieldBlock>
              ))}
              {item.notes ? (
                <FieldBlock label="Notes" last>
                  <T v="body" testID="detail-notes" selectable>
                    {item.notes}
                  </T>
                </FieldBlock>
              ) : null}
            </View>
          ) : (
            <View style={s.fields}>
              <FieldBlock
                label="Note"
                last
                actions={
                  <IconButton
                    testID="copy-note"
                    label="Copy note"
                    icon={(col) => <CopyIcon color={col} size={20} />}
                    onPress={() => copy(item.noteText, 'Note')}
                  />
                }
              >
                <T v="body" testID="detail-note" selectable>
                  {item.noteText}
                </T>
              </FieldBlock>
            </View>
          )}

          {item.tags.length > 0 ? (
            <View style={s.tags}>
              {item.tags.map((t) => (
                <View key={t} style={s.tag}>
                  <TagIcon color={c.brandText} size={14} />
                  <T v="caption" ink="brand">
                    {t}
                  </T>
                </View>
              ))}
            </View>
          ) : null}

          <Stack gap={4} style={s.meta}>
            <T v="caption" ink="faint">
              Created {dateTimeLabel(item.createdAtMs)}
            </T>
            <T v="caption" ink="faint">
              Modified {dateTimeLabel(item.updatedAtMs)}
              {item.pending ? ' · waiting to sync' : ''}
            </T>
          </Stack>
        </>
      )}

      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          ...(item?.type === 'login' && item.hasPassword
            ? [
                {
                  label: 'Copy password',
                  icon: (col: string) => <CopyIcon color={col} size={18} />,
                  onPress: copyPassword,
                },
              ]
            : []),
          {
            label: 'Move to trash',
            testID: 'item-trash',
            destructive: true,
            icon: (col: string) => <TrashIcon color={col} size={18} />,
            onPress: () => {
              app.actions.trash(id).then(() => {
                toast('Moved to trash');
                nav.pop();
              }, fail);
            },
          },
        ]}
      />
      <Sheet visible={confirmPurge} onClose={() => setConfirmPurge(false)} title="Delete for good?">
        <T v="body" ink="secondary">
          “{item?.title ?? ''}” will be deleted on every device. This cannot be undone.
        </T>
        <Button
          testID="item-purge-confirm"
          title="Delete permanently"
          kind="danger"
          onPress={() => {
            setConfirmPurge(false);
            app.actions.purge(id).then(() => {
              toast('Deleted');
              nav.pop();
            }, fail);
          }}
        />
        <Button title="Cancel" kind="secondary" onPress={() => setConfirmPurge(false)} />
      </Sheet>
    </Screen>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    hero: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.sm },
    fields: {
      backgroundColor: c.surface,
      borderRadius: radius.card,
      borderColor: c.line,
      borderWidth: 1,
      overflow: 'hidden',
    },
    block: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      paddingLeft: space.lg,
      paddingRight: space.sm,
      paddingVertical: space.md,
    },
    blockDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
    blockValue: { marginTop: 3 },
    conflict: { borderColor: c.cautionLine, backgroundColor: c.cautionWash },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    tag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: c.brandSoft,
      borderRadius: radius.pill,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    meta: { paddingHorizontal: space.xs },
  }),
);
