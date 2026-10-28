import { useColorScheme } from 'react-native';

/** The web app's design tokens (apps/web/src/app/globals.css), light and dark. */
const light = {
  brand: '#6d4aff',
  brandStrong: '#3f22c9',
  brandText: '#4a2bd6',
  brandSoft: '#eee9ff',
  brandWash: '#f6f3ff',
  brandLine: '#c6b8ff',
  canvas: '#f8f7f4',
  surface: '#ffffff',
  ink: '#20212b',
  inkSecondary: '#3a3b47',
  inkMuted: '#5e6070',
  line: '#e6e3dc',
  lineInput: '#d3cfc5',
  subtle: '#f3f1ec',
  danger: '#b42318',
  dangerWash: '#fdecea',
  cautionStrong: '#6b3a00',
  cautionWash: '#fff4e5',
  cautionLine: '#f5d9ae',
};

export type Palette = typeof light;

const dark: Palette = {
  brand: '#7357ff',
  brandStrong: '#d2c8ff',
  brandText: '#b3a1ff',
  brandSoft: '#2b2452',
  brandWash: '#1f1b38',
  brandLine: '#4a3d8f',
  canvas: '#16151c',
  surface: '#1e1d26',
  ink: '#eceaf2',
  inkSecondary: '#cfcdd8',
  inkMuted: '#9b99a8',
  line: '#2f2e39',
  lineInput: '#44434f',
  subtle: '#25242e',
  danger: '#f97066',
  dangerWash: '#3a1714',
  cautionStrong: '#f5c26b',
  cautionWash: '#33240e',
  cautionLine: '#5c4214',
};

/** The palette for the system appearance; components re-render when it changes. */
export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

/** Builds a style sheet once per appearance and returns a hook that picks the current one. */
export function themed<T>(make: (c: Palette) => T): () => T {
  const sheets = { light: make(light), dark: make(dark) };
  return function useThemed() {
    return useColorScheme() === 'dark' ? sheets.dark : sheets.light;
  };
}

export const radius = { control: 8, row: 10, card: 16 } as const;
