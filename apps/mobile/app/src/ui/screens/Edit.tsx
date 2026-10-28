import { checkMasterPassword, ITEM_LIMITS, parseTags, type ItemDraft } from '@ruvee/vault';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { VaultApp } from '../../vault/useVaultApp';
import { errorText } from '../format';
import { CloseIcon, DiceIcon, PlusIcon, StarIcon } from '../icons';
import {
  Banner,
  Button,
  Card,
  Field,
  HStack,
  Row,
  Screen,
  Section,
  Segmented,
  Sheet,
  StrengthMeter,
  T,
  Toggle,
  TopBar,
  useToast,
} from '../kit';
import { useNav } from '../nav';
import { space, themed, useColors } from '../theme';
import { GeneratorPanel } from './Generator';

/**
 * Item fields are excluded from the system Autofill service (`importantForAutofill="no"`), so
 * another password manager or Google Autofill is never offered an item's username or password
 * to save, and Ruvee's own autofill service never fills into its own editor.
 */
export function EditScreen({ app, draft }: { app: VaultApp; draft: ItemDraft }) {
  const s = useStyles();
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const [kind, setKind] = useState<ItemDraft['type']>(draft.type);
  const [title, setTitle] = useState(draft.title);
  const [username, setUsername] = useState(draft.username);
  const [password, setPassword] = useState(draft.password);
  const [urls, setUrls] = useState<string[]>(draft.urls.length > 0 ? [...draft.urls] : ['']);
  const [notes, setNotes] = useState(draft.notes);
  const [noteText, setNoteText] = useState(draft.noteText);
  const [tags, setTags] = useState(draft.tags.join(', '));
  const [favorite, setFavorite] = useState(draft.favorite);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const login = kind === 'login';
  const isNew = draft.id === undefined;

  const next: ItemDraft = {
    ...draft,
    type: kind,
    title: title.trim(),
    username: login ? username : '',
    password: login ? password : '',
    urls: login ? urls.map((u) => u.trim()).filter(Boolean) : [],
    notes: login ? notes : '',
    noteText: login ? '' : noteText,
    tags: parseTags(tags),
    favorite,
  };
  const dirty =
    next.title !== draft.title ||
    next.username !== draft.username ||
    next.password !== draft.password ||
    next.notes !== draft.notes ||
    next.noteText !== draft.noteText ||
    next.favorite !== draft.favorite ||
    next.type !== draft.type ||
    next.urls.join('\n') !== draft.urls.join('\n') ||
    next.tags.join('\n') !== draft.tags.join('\n');

  const save = () => {
    if (!next.title) {
      setError('Give the item a title.');
      return;
    }
    if (next.tags.length > ITEM_LIMITS.tags) {
      setError(`Use at most ${String(ITEM_LIMITS.tags)} tags.`);
      return;
    }
    setBusy(true);
    setError(null);
    app.actions.save(next).then(
      (summary) => {
        toast(isNew ? 'Saved to your vault' : 'Changes saved');
        if (isNew) nav.replace({ name: 'item', id: summary.id });
        else nav.pop();
      },
      (e: unknown) => {
        setError(errorText(e));
        setBusy(false);
      },
    );
  };

  const cancel = () => {
    if (dirty) setDiscarding(true);
    else nav.pop();
  };

  const strength = password ? checkMasterPassword(password).strength : null;

  return (
    <Screen
      header={
        <TopBar
          title={isNew ? (login ? 'New login' : 'New note') : 'Edit item'}
          right={
            <Button
              testID="edit-save"
              title="Save"
              size="sm"
              busy={busy}
              disabled={!title.trim()}
              onPress={save}
            />
          }
          onBack={cancel}
          backTestID="edit-cancel"
          backLabel="Cancel"
        />
      }
    >
      {isNew ? (
        <Segmented
          testID="edit-type"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'login', label: 'Login' },
            { value: 'note', label: 'Secure note' },
          ]}
        />
      ) : null}
      <Card>
        <Field
          label="Title"
          testID="edit-title"
          importantForAutofill="no"
          value={title}
          onChangeText={setTitle}
          maxLength={ITEM_LIMITS.title}
          placeholder={login ? 'Bank, email, Wi-Fi…' : 'Recovery codes, door PIN…'}
        />
        {login ? (
          <>
            <Field
              label="Username or email"
              testID="edit-username"
              importantForAutofill="no"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              maxLength={ITEM_LIMITS.username}
            />
            <Field
              label="Password"
              testID="edit-password"
              importantForAutofill="no"
              value={password}
              onChangeText={setPassword}
              secure
              mono
              autoCapitalize="none"
              maxLength={ITEM_LIMITS.password}
              right={
                <Pressable
                  testID="edit-generate"
                  accessibilityRole="button"
                  accessibilityLabel="Generate a password"
                  hitSlop={10}
                  onPress={() => setGenerating(true)}
                >
                  <DiceIcon color={c.brandText} size={21} />
                </Pressable>
              }
              hint={
                strength ? <StrengthMeter strength={strength} testID="edit-strength" /> : undefined
              }
            />
          </>
        ) : (
          <Field
            label="Note"
            testID="edit-note-text"
            importantForAutofill="no"
            value={noteText}
            onChangeText={setNoteText}
            multiline
            maxLength={ITEM_LIMITS.notes}
          />
        )}
      </Card>

      {login ? (
        <Card>
          {urls.map((url, i) => (
            <HStack key={i} gap={space.sm} center={false}>
              <View style={s.fill}>
                <Field
                  label={urls.length > 1 ? `Website ${String(i + 1)}` : 'Website'}
                  testID={i === 0 ? 'edit-url' : `edit-url-${String(i)}`}
                  importantForAutofill="no"
                  value={url}
                  onChangeText={(v) => setUrls((all) => all.map((u, j) => (j === i ? v : u)))}
                  autoCapitalize="none"
                  keyboardType="url"
                  placeholder="https://example.com"
                  maxLength={ITEM_LIMITS.url}
                />
              </View>
              {urls.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove this website"
                  onPress={() => setUrls((all) => all.filter((_u, j) => j !== i))}
                  style={s.remove}
                  hitSlop={8}
                >
                  <CloseIcon color={c.inkMuted} size={18} />
                </Pressable>
              ) : null}
            </HStack>
          ))}
          {urls.length < ITEM_LIMITS.urls ? (
            <Button
              testID="edit-add-url"
              title="Add another website"
              kind="ghost"
              size="sm"
              icon={(col) => <PlusIcon color={col} size={16} />}
              onPress={() => setUrls((all) => [...all, ''])}
            />
          ) : null}
          <Field
            label="Notes"
            testID="edit-notes"
            importantForAutofill="no"
            value={notes}
            onChangeText={setNotes}
            multiline
            maxLength={ITEM_LIMITS.notes}
          />
        </Card>
      ) : null}

      <Section>
        <Row
          title="Favorite"
          icon={(col) => (
            <StarIcon color={favorite ? c.caution : col} filled={favorite} size={18} />
          )}
          tint="caution"
          right={
            <Toggle
              testID="edit-favorite"
              label="Favorite"
              value={favorite}
              onValueChange={setFavorite}
            />
          }
        />
      </Section>
      <Field
        label="Tags"
        testID="edit-tags"
        importantForAutofill="no"
        value={tags}
        onChangeText={setTags}
        autoCapitalize="none"
        placeholder="work, finance"
        hint="Separate tags with commas."
      />

      {error ? (
        <Banner tone="danger" testID="edit-error">
          {error}
        </Banner>
      ) : null}

      <Sheet visible={generating} onClose={() => setGenerating(false)} title="Generate a password">
        <GeneratorPanel
          onUse={(value) => {
            setPassword(value);
            setGenerating(false);
          }}
        />
      </Sheet>
      <Sheet visible={discarding} onClose={() => setDiscarding(false)} title="Discard changes?">
        <T v="body" ink="secondary">
          Your changes to this item haven't been saved.
        </T>
        <Button
          testID="edit-discard"
          title="Discard"
          kind="danger"
          onPress={() => {
            setDiscarding(false);
            nav.pop();
          }}
        />
        <Button title="Keep editing" kind="secondary" onPress={() => setDiscarding(false)} />
      </Sheet>
    </Screen>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    fill: { flex: 1 },
    remove: { paddingTop: 36, paddingHorizontal: 4 },
  }),
);
