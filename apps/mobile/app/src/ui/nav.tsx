import type { ItemDraft } from '@ruvee/vault';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DiceIcon, SlidersIcon, VaultIcon } from './icons';
import { space, themed, type, useColors } from './theme';

/**
 * A small stack-and-tabs navigator: each tab keeps its own stack of screens; a pushed screen
 * slides in over the one below, which stays mounted (its scroll position and input survive)
 * but is taken out of layout and of the accessibility tree once covered.
 */

export type Route =
  | { readonly name: 'vault' }
  | { readonly name: 'item'; readonly id: string }
  | { readonly name: 'edit'; readonly draft: ItemDraft }
  | { readonly name: 'generator' }
  | { readonly name: 'settings' }
  | { readonly name: 'devices' }
  | { readonly name: 'addDevice' }
  | { readonly name: 'activity' }
  | { readonly name: 'changePassword' }
  | { readonly name: 'recoveryKit' }
  | { readonly name: 'secretKey' }
  | { readonly name: 'export' }
  | { readonly name: 'autofill' }
  | { readonly name: 'biometrics' }
  | { readonly name: 'erase' };

export type Tab = 'vault' | 'generator' | 'settings';

interface Entry {
  readonly key: string;
  readonly route: Route;
  readonly leaving: boolean;
}

interface Navigation {
  push(route: Route): void;
  pop(): void;
  /** Replaces the top screen (an editor that saved becomes the item it saved). */
  replace(route: Route): void;
  popToRoot(): void;
  setTab(tab: Tab): void;
  readonly tab: Tab;
}

const NavContext = createContext<Navigation | null>(null);

export function useNav(): Navigation {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('useNav outside the navigator');
  return nav;
}

const ROOTS: Record<Tab, Route> = {
  vault: { name: 'vault' },
  generator: { name: 'generator' },
  settings: { name: 'settings' },
};

let nextKey = 0;
const entry = (route: Route): Entry => {
  nextKey += 1;
  return { key: `${route.name}-${String(nextKey)}`, route, leaving: false };
};

export function Navigator({ render }: { render: (route: Route) => ReactNode }) {
  const [tab, setTabState] = useState<Tab>('vault');
  const [stacks, setStacks] = useState<Record<Tab, Entry[]>>(() => ({
    vault: [entry(ROOTS.vault)],
    generator: [entry(ROOTS.generator)],
    settings: [entry(ROOTS.settings)],
  }));
  const [moving, setMoving] = useState(false);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const update = useCallback((change: (stack: Entry[]) => Entry[]) => {
    setStacks((all) => ({ ...all, [tabRef.current]: change(all[tabRef.current]) }));
  }, []);

  const nav = useMemo<Navigation>(
    () => ({
      tab,
      push(route) {
        setMoving(true);
        update((stack) => [...stack, entry(route)]);
      },
      pop() {
        update((stack) => {
          const live = stack.filter((e) => !e.leaving);
          if (live.length <= 1) return stack;
          setMoving(true);
          const top = live[live.length - 1];
          return stack.map((e) => (e === top ? { ...e, leaving: true } : e));
        });
      },
      replace(route) {
        update((stack) => [...stack.slice(0, -1), { ...entry(route) }]);
      },
      popToRoot() {
        update((stack) => stack.slice(0, 1));
      },
      setTab(next) {
        setTabState(next);
      },
    }),
    [tab, update],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const stack = stacks[tabRef.current].filter((e) => !e.leaving);
      if (stack.length > 1) {
        nav.pop();
        return true;
      }
      if (tabRef.current !== 'vault') {
        setTabState('vault');
        return true;
      }
      return false;
    });
    return () => {
      sub.remove();
    };
  }, [stacks, nav]);

  const remove = useCallback((t: Tab, key: string) => {
    setStacks((all) => ({ ...all, [t]: all[t].filter((e) => e.key !== key) }));
    setMoving(false);
  }, []);

  const s = useStyles();
  const current = stacks[tab].filter((e) => !e.leaving);
  const showTabs = current.length === 1;

  return (
    <NavContext.Provider value={nav}>
      <View style={s.root}>
        {(Object.keys(stacks) as Tab[]).map((t) => (
          <View key={t} style={[s.layer, t !== tab && s.gone]}>
            {stacks[t].map((e, i, all) => {
              const top = all.length - 1;
              // The screen right under the top stays drawn while the top slides.
              const visible = i === top || (moving && i === top - 1);
              return (
                <Card
                  key={e.key}
                  root={i === 0}
                  leaving={e.leaving}
                  visible={visible}
                  onEntered={() => setMoving(false)}
                  onGone={() => remove(t, e.key)}
                >
                  {render(e.route)}
                </Card>
              );
            })}
          </View>
        ))}
      </View>
      {showTabs ? <TabBar tab={tab} onTab={nav.setTab} /> : null}
    </NavContext.Provider>
  );
}

function Card({
  root,
  leaving,
  visible,
  onEntered,
  onGone,
  children,
}: {
  root: boolean;
  leaving: boolean;
  visible: boolean;
  onEntered: () => void;
  onGone: () => void;
  children: ReactNode;
}) {
  const s = useStyles();
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(root ? 0 : width)).current;

  useEffect(() => {
    if (root) return;
    Animated.timing(x, {
      toValue: 0,
      duration: 300,
      easing: Easing.out(Easing.exp),
      useNativeDriver: true,
    }).start(() => onEntered());
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!leaving) return;
    Animated.timing(x, {
      toValue: width,
      duration: 220,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onGone());
    // Once, when it starts leaving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  return (
    <Animated.View
      pointerEvents={leaving ? 'none' : 'auto'}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      style={[s.card, !visible && s.gone, { transform: [{ translateX: x }] }]}
    >
      {children}
    </Animated.View>
  );
}

const TABS: readonly { tab: Tab; label: string; icon: (color: string) => ReactNode }[] = [
  { tab: 'vault', label: 'Vault', icon: (color) => <VaultIcon color={color} size={24} /> },
  { tab: 'generator', label: 'Generator', icon: (color) => <DiceIcon color={color} size={24} /> },
  { tab: 'settings', label: 'Settings', icon: (color) => <SlidersIcon color={color} size={24} /> },
];

function TabBar({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  const s = useStyles();
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[s.tabBar, { paddingBottom: Math.max(insets.bottom, space.sm) }]}
      accessibilityRole="tablist"
    >
      {TABS.map((t) => {
        const on = t.tab === tab;
        const color = on ? c.brandText : c.inkMuted;
        return (
          <Pressable
            key={t.tab}
            testID={`tab-${t.tab}`}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: on }}
            onPress={() => onTab(t.tab)}
            style={s.tab}
          >
            <View style={[s.tabPill, on && s.tabPillOn]}>{t.icon(color)}</View>
            <Text style={[type.caption, { color }]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themed((c) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.canvas },
    layer: { ...StyleSheet.absoluteFill },
    gone: { display: 'none' },
    card: {
      ...StyleSheet.absoluteFill,
      backgroundColor: c.canvas,
      shadowColor: c.shadow,
      shadowOpacity: 0.12,
      shadowRadius: 12,
      shadowOffset: { width: -4, height: 0 },
      elevation: 6,
    },
    tabBar: {
      flexDirection: 'row',
      backgroundColor: c.surface,
      borderTopColor: c.line,
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingTop: space.sm,
    },
    tab: { flex: 1, alignItems: 'center', gap: 2 },
    tabPill: {
      width: 60,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabPillOn: { backgroundColor: c.brandSoft },
  }),
);
