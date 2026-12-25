import type { ItemDraft, ItemSummary, SyncStatus } from '@ruvee/vault';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { VaultApp } from '../../vault/useVaultApp';
import { errorText, hostOf, plural, relativeTime } from '../format';
import {
  CloudOffIcon,
  GridIcon,
  KeyIcon,
  LockIcon,
  NoteIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
} from '../icons';
import {
  ActionSheet,
  Badge,
  Banner,
  Chip,
  EmptyState,
  IconButton,
  ItemAvatar,
  SearchField,
  T,
} from '../kit';
import { messageFor } from '../messages';
import { useNav } from '../nav';
import { radius, space, themed, useColors } from '../theme';

export const SYNC_LABEL: Record<SyncStatus['state'], string> = {
  synced: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline: changes are saved on this device and sync later',
  pending: 'Changes waiting to sync',
  session_expired: 'Session ended: unlock again to sync',
  integrity_error: "Read-only: the server's copy didn't pass Ruvee's checks",
  maintenance: 'The server is being restored: read-only',
  reopening: 'Your account waits to be reopened: read-only',
  conflicts_full: 'Sync paused: resolve some conflicts to continue. Nothing was deleted',
};

const NOTICE: Record<NonNullable<VaultApp['notice']>, string> = {
  device_key_missing: messageFor('device_key_missing'),
  migration_required: messageFor('migration_required'),
  login_failed:
    'The server did not accept your password for this device. Your local copy works offline.',
  offline: "Can't reach the server. Your local copy works offline.",
  rate_limited: messageFor('rate_limited'),
  maintenance: messageFor('server_maintenance'),
  reopening: messageFor('server_reopening'),
  account_disabled: messageFor('account_disabled'),
  device_unknown: 'The server does not know this device. Your local copy works offline.',
};

type Filter =
  | { readonly kind: 'all' | 'login' | 'note' | 'favorites' | 'trash' }
  | { readonly kind: 'tag'; readonly tag: string };

const TITLES = {
  all: 'All items',
  login: 'Logins',
  note: 'Secure notes',
  favorites: 'Favorites',
  trash: 'Trash',
} as const;

export function emptyDraft(type: ItemDraft['type']): ItemDraft {
  return {
    type,
    title: '',
    username: '',
    password: '',
    urls: [],
    notes: '',
    noteText: '',
    tags: [],
    favorite: false,
  };
}

function matches(filter: Filter, i: ItemSummary): boolean {
  if (filter.kind === 'trash') return i.trashed;
  if (i.trashed) return false;
  switch (filter.kind) {
    case 'login':
    case 'note':
      return i.type === filter.kind;
    case 'favorites':
      return i.favorite;
    case 'tag':
      return i.tags.includes(filter.tag);
    default:
      return true;
  }
}

export function VaultListScreen({ app }: { app: VaultApp }) {
  const s = useStyles();
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [syncing, setSyncing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tags = useMemo(
    () => [...new Set(app.items.filter((i) => !i.trashed).flatMap((i) => i.tags))].sort(),
    [app.items],
  );
  const counts = useMemo(
    () => ({
      all: app.items.filter((i) => !i.trashed).length,
      favorites: app.items.filter((i) => !i.trashed && i.favorite).length,
      trash: app.items.filter((i) => i.trashed).length,
    }),
    [app.items],
  );
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return app.items
      .filter((i) => matches(filter, i))
      .filter(
        (i) =>
          !q ||
          i.title.toLowerCase().includes(q) ||
          i.subtitle.toLowerCase().includes(q) ||
          i.urls.some((u) => u.toLowerCase().includes(q)) ||
          i.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }, [app.items, query, filter]);
  const sections = useMemo(() => {
    const groups = new Map<string, ItemSummary[]>();
    for (const item of visible) {
      const first = item.title.trim().charAt(0).toUpperCase();
      const key = /[A-Z]/.test(first) ? first : '#';
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups].map(([title, data]) => ({ title, data }));
  }, [visible]);

  const sync = app.sync;
  const conflicts = app.items.filter((i) => i.conflict !== null).length;
  const syncNow = () => {
    setSyncing(true);
    setError(null);
    app.actions.syncNow().then(
      () => {
        setSyncing(false);
      },
      (e: unknown) => {
        setError(errorText(e));
        setSyncing(false);
      },
    );
  };
  const title = filter.kind === 'tag' ? `#${filter.tag}` : TITLES[filter.kind];
  const ok = sync?.state === 'synced' || sync?.state === 'syncing';

  const header = (
    <View style={s.header}>
      <View style={s.titleRow}>
        <View style={s.fill}>
          <T v="title" header>
            {title}
          </T>
          {sync ? (
            <View style={s.syncRow}>
              <View style={[s.dot, { backgroundColor: ok ? c.success : c.caution }]} />
              <T
                v="caption"
                ink={ok ? 'muted' : 'caution'}
                testID="sync-status"
                numberOfLines={2}
                style={s.fill}
              >
                {SYNC_LABEL[sync.state]}
                {sync.pendingCount > 0 ? ` · ${String(sync.pendingCount)} pending` : ''}
              </T>
            </View>
          ) : null}
        </View>
        <IconButton
          testID="vault-sync"
          label="Sync now"
          busy={syncing}
          icon={(col) => <RefreshIcon color={col} size={22} />}
          onPress={syncNow}
        />
        <IconButton
          testID="vault-lock"
          label="Lock"
          tone="soft"
          icon={(col) => <LockIcon color={col} size={21} />}
          onPress={() => app.actions.lock()}
        />
      </View>
      {app.notice ? (
        <Banner tone="caution" testID="session-notice">
          {NOTICE[app.notice]}
        </Banner>
      ) : null}
      {conflicts > 0 ? (
        <Banner tone="caution" testID="conflict-banner">
          {conflicts === 1 ? '1 item was' : `${String(conflicts)} items were`} changed here and on
          another device. Open it to choose which version to keep.
        </Banner>
      ) : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <SearchField
        testID="vault-search"
        value={query}
        onChangeText={setQuery}
        placeholder="Search your vault"
        icon={(col) => <SearchIcon color={col} size={19} />}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.chips}
        keyboardShouldPersistTaps="handled"
      >
        <Chip
          testID="filter-all"
          label="All"
          count={counts.all}
          selected={filter.kind === 'all'}
          icon={(col) => <GridIcon color={col} size={16} />}
          onPress={() => setFilter({ kind: 'all' })}
        />
        <Chip
          testID="filter-favorites"
          label="Favorites"
          selected={filter.kind === 'favorites'}
          icon={(col) => <StarIcon color={col} size={16} />}
          onPress={() => setFilter({ kind: 'favorites' })}
        />
        <Chip
          testID="filter-login"
          label="Logins"
          selected={filter.kind === 'login'}
          icon={(col) => <KeyIcon color={col} size={16} />}
          onPress={() => setFilter({ kind: 'login' })}
        />
        <Chip
          testID="filter-note"
          label="Notes"
          selected={filter.kind === 'note'}
          icon={(col) => <NoteIcon color={col} size={16} />}
          onPress={() => setFilter({ kind: 'note' })}
        />
        {tags.map((t) => (
          <Chip
            key={t}
            testID={`filter-tag-${t}`}
            label={t}
            selected={filter.kind === 'tag' && filter.tag === t}
            icon={(col) => <TagIcon color={col} size={16} />}
            onPress={() => setFilter({ kind: 'tag', tag: t })}
          />
        ))}
        <Chip
          testID="filter-trash"
          label="Trash"
          {...(counts.trash > 0 ? { count: counts.trash } : {})}
          selected={filter.kind === 'trash'}
          icon={(col) => <TrashIcon color={col} size={16} />}
          onPress={() => setFilter({ kind: 'trash' })}
        />
      </ScrollView>
      <T v="caption" ink="muted" testID="item-count">
        {visible.length === 1 ? '1 item' : `${String(visible.length)} items`}
      </T>
    </View>
  );

  const empty =
    app.items.length === 0 ? (
      <EmptyState
        icon={(col) => <KeyIcon color={col} size={28} />}
        title="Your vault is empty"
        body="Add a login or a secure note. It is encrypted on this phone before it syncs."
      />
    ) : filter.kind === 'trash' && !query ? (
      <EmptyState
        icon={(col) => <TrashIcon color={col} size={28} />}
        title="Trash is empty"
        body="Items you move to the trash stay here until you delete them for good."
      />
    ) : (
      <EmptyState
        icon={(col) => <SearchIcon color={col} size={28} />}
        title="Nothing matches"
        body={query ? `No item matches “${query}”.` : 'No items in this view yet.'}
      />
    );

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <SectionList
        sections={sections}
        keyExtractor={(i) => i.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.listContent}
        refreshControl={
          <RefreshControl
            refreshing={syncing}
            onRefresh={syncNow}
            colors={[c.brand]}
            progressBackgroundColor={c.surface}
          />
        }
        renderSectionHeader={({ section }) => (
          <T v="eyebrow" ink="faint" style={s.letter}>
            {section.title}
          </T>
        )}
        renderItem={({ item, index, section }) => (
          <ItemRow
            item={item}
            first={index === 0}
            last={index === section.data.length - 1}
            onPress={() => nav.push({ name: 'item', id: item.id })}
          />
        )}
        ListFooterComponent={
          sync?.lastSyncedAtMs ? (
            <View style={s.footer}>
              {sync.state === 'offline' ? <CloudOffIcon color={c.inkFaint} size={16} /> : null}
              <T v="caption" ink="faint" center>
                Last synced {relativeTime(sync.lastSyncedAtMs)} · {plural(counts.all, 'item')}
              </T>
            </View>
          ) : undefined
        }
      />
      {filter.kind !== 'trash' ? (
        <Pressable
          testID="vault-add"
          accessibilityRole="button"
          accessibilityLabel="Add an item"
          onPress={() => setAdding(true)}
          style={({ pressed }) => [s.fab, pressed && s.fabPressed]}
        >
          <PlusIcon color={c.onBrand} size={26} />
        </Pressable>
      ) : null}
      <ActionSheet
        visible={adding}
        onClose={() => setAdding(false)}
        title="Add to your vault"
        actions={[
          {
            label: 'Login',
            subtitle: 'A website or app account',
            testID: 'add-login',
            icon: (col) => <KeyIcon color={col} size={18} />,
            onPress: () => nav.push({ name: 'edit', draft: emptyDraft('login') }),
          },
          {
            label: 'Secure note',
            subtitle: 'Text only you can read',
            testID: 'add-note',
            icon: (col) => <NoteIcon color={col} size={18} />,
            onPress: () => nav.push({ name: 'edit', draft: emptyDraft('note') }),
          },
        ]}
      />
    </View>
  );
}

function ItemRow({
  item,
  first,
  last,
  onPress,
}: {
  item: ItemSummary;
  first: boolean;
  last: boolean;
  onPress: () => void;
}) {
  const s = useStyles();
  const c = useColors();
  const subtitle =
    item.subtitle ||
    (item.urls[0] ? hostOf(item.urls[0]) : item.type === 'note' ? 'Secure note' : '');
  return (
    <Pressable
      testID={`item-${item.title}`}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        first && s.rowFirst,
        last && s.rowLast,
        !last && s.rowDivider,
        pressed && s.rowPressed,
      ]}
    >
      <ItemAvatar title={item.title} kind={item.type} />
      <View style={s.fill}>
        <T v="bodyStrong" numberOfLines={1}>
          {item.title}
        </T>
        {subtitle ? (
          <T v="small" ink="muted" numberOfLines={1}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {item.conflict ? (
        <Badge label="Conflict" tone="caution" />
      ) : item.pending ? (
        <Badge label="Pending" tone="neutral" />
      ) : null}
      {item.favorite ? <StarIcon color={c.caution} filled size={18} /> : null}
    </Pressable>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    fill: { flex: 1 },
    screen: { flex: 1, backgroundColor: c.canvas },
    header: { gap: space.md, paddingBottom: space.sm },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingTop: space.md },
    syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    chips: { gap: space.sm, paddingRight: space.xl },
    listContent: { paddingHorizontal: space.xl, paddingBottom: 120 },
    letter: { paddingTop: space.lg, paddingBottom: space.sm, paddingHorizontal: space.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      backgroundColor: c.surface,
      paddingHorizontal: space.lg,
      paddingVertical: 12,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderColor: c.line,
    },
    rowFirst: {
      borderTopWidth: 1,
      borderTopLeftRadius: radius.row + 4,
      borderTopRightRadius: radius.row + 4,
    },
    rowLast: {
      borderBottomWidth: 1,
      borderBottomLeftRadius: radius.row + 4,
      borderBottomRightRadius: radius.row + 4,
    },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
    rowPressed: { backgroundColor: c.hover },
    footer: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: space.xl },
    fab: {
      position: 'absolute',
      right: space.xl,
      bottom: space.xl,
      width: 60,
      height: 60,
      borderRadius: 20,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: c.brand,
      shadowOpacity: 0.45,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    fabPressed: { transform: [{ scale: 0.94 }] },
  }),
);
