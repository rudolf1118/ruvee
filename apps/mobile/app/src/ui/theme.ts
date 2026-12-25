import { useSyncExternalStore } from 'react';
import { Appearance, useColorScheme, type TextStyle } from 'react-native';

/** The web app's design tokens (apps/web/src/app/globals.css), light and dark. */
const light = {
  brand: '#6d4aff',
  brandHover: '#5a36f0',
  brandStrong: '#3f22c9',
  brandText: '#4a2bd6',
  brandSoft: '#eee9ff',
  brandTint: '#f1edff',
  brandWash: '#f6f3ff',
  brandLine: '#c6b8ff',
  onBrand: '#ffffff',
  /** The welcome film's full-screen violet. */
  cover: '#6d4aff',
  canvas: '#f8f7f4',
  surface: '#ffffff',
  raised: '#ffffff',
  ink: '#20212b',
  inkSecondary: '#3a3b47',
  inkMuted: '#5e6070',
  inkFaint: '#8a8c99',
  line: '#e6e3dc',
  lineSoft: '#eeebe5',
  lineStrong: '#dcd8cf',
  lineInput: '#d3cfc5',
  hover: '#efede7',
  subtle: '#f3f1ec',
  avatar: '#f4f1eb',
  avatarLine: '#e6e2da',
  danger: '#b42318',
  dangerStrong: '#8f1c13',
  dangerWash: '#fdecea',
  dangerLine: '#f4c7c2',
  caution: '#b26a00',
  cautionStrong: '#6b3a00',
  cautionWash: '#fff4e5',
  cautionLine: '#f5d9ae',
  success: '#1f7a4d',
  successWash: '#e8f5ee',
  successLine: '#b9e0cb',
  scrim: 'rgba(20, 19, 28, 0.42)',
  shadow: '#20212b',
  digit: '#2f6fdb',
  symbol: '#c2410c',
};

export type Palette = typeof light;

const dark: Palette = {
  brand: '#7357ff',
  brandHover: '#8a72ff',
  brandStrong: '#d2c8ff',
  brandText: '#b3a1ff',
  brandSoft: '#2b2452',
  brandTint: '#251f45',
  brandWash: '#1f1b38',
  brandLine: '#4a3d8f',
  onBrand: '#ffffff',
  cover: '#5b3fe6',
  canvas: '#16151c',
  surface: '#1e1d26',
  raised: '#24232d',
  ink: '#eceaf2',
  inkSecondary: '#cfcdd8',
  inkMuted: '#9b99a8',
  inkFaint: '#74727f',
  line: '#2f2e39',
  lineSoft: '#292833',
  lineStrong: '#3b3a46',
  lineInput: '#44434f',
  hover: '#2a2934',
  subtle: '#25242e',
  avatar: '#2a2934',
  avatarLine: '#3b3a46',
  danger: '#f97066',
  dangerStrong: '#fda29b',
  dangerWash: '#3a1714',
  dangerLine: '#5c2420',
  caution: '#f5c26b',
  cautionStrong: '#f5c26b',
  cautionWash: '#33240e',
  cautionLine: '#5c4214',
  success: '#5fd39a',
  successWash: '#12301f',
  successLine: '#1f5537',
  scrim: 'rgba(0, 0, 0, 0.6)',
  shadow: '#000000',
  digit: '#7fb0ff',
  symbol: '#ffa66b',
};

// ---- Appearance: follow the system, or the user's choice (kept in the device store) ----

export type AppearancePreference = 'system' | 'light' | 'dark';

let preference: AppearancePreference = 'system';
const listeners = new Set<() => void>();

export function setAppearancePreference(next: AppearancePreference): void {
  if (next === preference) return;
  preference = next;
  // Native views (the status bar, alerts, the keyboard) follow too.
  Appearance.setColorScheme(next === 'system' ? 'unspecified' : next);
  for (const listener of listeners) listener();
}

export function useAppearancePreference(): AppearancePreference {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => preference,
  );
}

export function useScheme(): 'light' | 'dark' {
  const system = useColorScheme();
  const chosen = useAppearancePreference();
  if (chosen !== 'system') return chosen;
  return system === 'dark' ? 'dark' : 'light';
}

/** The palette for the current appearance; components re-render when it changes. */
export function useColors(): Palette {
  return useScheme() === 'dark' ? dark : light;
}

/** Builds a style sheet once per appearance and returns a hook that picks the current one. */
export function themed<T>(make: (c: Palette) => T): () => T {
  const sheets = { light: make(light), dark: make(dark) };
  return function useThemed() {
    return useScheme() === 'dark' ? sheets.dark : sheets.light;
  };
}

// ---- Type: Hanken Grotesk and JetBrains Mono, as on the web (assets/fonts, OFL) ----

export const font = {
  regular: 'HankenGrotesk-Regular',
  medium: 'HankenGrotesk-Medium',
  semibold: 'HankenGrotesk-SemiBold',
  bold: 'HankenGrotesk-Bold',
  extrabold: 'HankenGrotesk-ExtraBold',
  mono: 'JetBrainsMono-Regular',
  monoMedium: 'JetBrainsMono-Medium',
} as const;

/** Android picks the face by family name; `fontWeight` would make it fake a bold. */
export const type = {
  display: { fontFamily: font.extrabold, fontSize: 34, lineHeight: 40, letterSpacing: -0.6 },
  title: { fontFamily: font.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  heading: { fontFamily: font.bold, fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  subheading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 23 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  smallStrong: { fontFamily: font.semibold, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: font.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.1 },
  caption: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  eyebrow: { fontFamily: font.bold, fontSize: 12, lineHeight: 16, letterSpacing: 0.8 },
  mono: { fontFamily: font.mono, fontSize: 16, lineHeight: 24 },
  monoLarge: { fontFamily: font.monoMedium, fontSize: 24, lineHeight: 34, letterSpacing: 0.5 },
} satisfies Record<string, TextStyle>;

export const radius = { control: 12, row: 14, card: 20, sheet: 28, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 40 } as const;
