import type { DeviceView } from '@ruvee/vault';
import { UiError } from '../vault/controller';
import { messageFor } from './messages';

export function errorText(e: unknown): string {
  return e instanceof UiError ? messageFor(e.code, e.retryAfterSeconds) : messageFor('internal');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

export function relativeTime(ms: number | null, now = Date.now()): string {
  if (ms === null) return 'never';
  const seconds = Math.round((now - ms) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${String(hours)} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return days === 1 ? 'yesterday' : `${String(days)} days ago`;
  return dateLabel(ms);
}

export function dateLabel(ms: number): string {
  const d = new Date(ms);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${String(d.getDate())} ${months[d.getMonth()] ?? ''}${sameYear ? '' : ` ${String(d.getFullYear())}`}`;
}

export function dateTimeLabel(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dateLabel(ms)}, ${hh}:${mm}`;
}

export const PLATFORM_NAMES: Record<DeviceView['platform'], string> = {
  web: 'Web browser',
  extension: 'Browser extension',
  ios: 'iPhone or iPad',
  android: 'Android phone',
};

/** "example.com" from a saved website, for list subtitles and autofill matching. */
export function hostOf(url: string): string {
  const trimmed = url.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:]+)/i.exec(withScheme);
  return (match?.[1] ?? trimmed).toLowerCase().replace(/^www\./, '');
}

/** A Recovery Key or pairing code in groups of four, easier to read aloud and to copy by hand. */
export function grouped(text: string, size = 4): string {
  const clean = text.replace(/\s+/g, '');
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i += size) parts.push(clean.slice(i, i + size));
  return parts.join(' ');
}
