import type { ItemSummary } from '@ruvee/vault';
import { hostOf } from '../ui/format';

export interface FillTarget {
  readonly packageName: string;
  /** Only when the requesting app is a known browser (android/.../autofill/StructureParser.kt). */
  readonly webDomain: string | null;
  readonly appLabel: string;
}

/** The website or app link a login saved from this target gets. */
export function targetUrl(t: FillTarget): string {
  return t.webDomain ? `https://${t.webDomain}` : `androidapp://${t.packageName}`;
}

export function targetName(t: FillTarget): string {
  return t.webDomain ?? t.appLabel ?? t.packageName;
}

/**
 * Logins that belong to the target. A browser's page matches a saved website with the same host
 * or a parent of it (a login for example.com is offered on accounts.example.com, not the
 * reverse). Any other app matches only a login that names its package (`androidapp://…`):
 * an app's claimed web domain is ignored.
 */
export function matches(item: ItemSummary, t: FillTarget): boolean {
  if (item.trashed || item.type !== 'login') return false;
  if (t.webDomain) {
    const page = t.webDomain.toLowerCase().replace(/^www\./, '');
    return item.urls.some((url) => {
      if (url.startsWith('androidapp://')) return false;
      const saved = hostOf(url);
      return saved.length > 0 && (page === saved || page.endsWith(`.${saved}`));
    });
  }
  const link = `androidapp://${t.packageName}`.toLowerCase();
  return item.urls.some((url) => url.trim().toLowerCase() === link);
}
