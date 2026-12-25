import { nativeSodium } from '../crypto/native-libsodium';

/**
 * The password generator. Every choice is `randombytes_uniform` from native libsodium, which is
 * unbiased for any bound, so each character is uniform over its set and the order is a uniform
 * shuffle. Nothing generated is stored or logged; a value lives in screen state until it is
 * copied, saved into an item, or replaced.
 */

export interface GeneratorOptions {
  readonly length: number;
  readonly upper: boolean;
  readonly lower: boolean;
  readonly digits: boolean;
  readonly symbols: boolean;
  readonly avoidAmbiguous: boolean;
}

export const GENERATOR_DEFAULTS: GeneratorOptions = {
  length: 20,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: true,
};

export const LENGTH_MIN = 8;
export const LENGTH_MAX = 64;

const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/~',
} as const;
const AMBIGUOUS = new Set('IlO01o|`\'"');

function classes(o: GeneratorOptions): string[] {
  const chosen = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => o[k])
    .map((k) => [...SETS[k]].filter((ch) => !o.avoidAmbiguous || !AMBIGUOUS.has(ch)).join(''));
  return chosen.length > 0 ? chosen : [SETS.lower];
}

function pick(set: string): string {
  return set.charAt(nativeSodium.randombytes_uniform(set.length));
}

/** At least one character from every chosen set, the rest from all of them, then shuffled. */
export function generatePassword(o: GeneratorOptions): string {
  const length = Math.min(LENGTH_MAX, Math.max(LENGTH_MIN, Math.round(o.length)));
  const sets = classes(o);
  const all = sets.join('');
  const chars = sets.map(pick);
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = nativeSodium.randombytes_uniform(i + 1);
    const t = chars[i] as string;
    chars[i] = chars[j] as string;
    chars[j] = t;
  }
  return chars.join('');
}

/** Bits of entropy of a password this generator could produce with these options. */
export function entropyBits(o: GeneratorOptions): number {
  const pool = classes(o).join('').length;
  return Math.floor(o.length * Math.log2(pool));
}

export function strengthOfBits(bits: number): 'weak' | 'fair' | 'strong' {
  if (bits < 60) return 'weak';
  if (bits < 90) return 'fair';
  return 'strong';
}
