import type { Store } from './domain.js';
import { loadSnapshot } from './snapshot.js';

export type LocaleSupport = 'listed' | 'unverified' | 'unsupported';

/** Normalize en_US / en-us / EN-us to en-US (script subtags title-cased). */
export function normalizeLocaleTag(tag: string): string {
  const parts = tag.trim().replace(/_/g, '-').split('-').filter(Boolean);
  return parts
    .map((part, index) => {
      if (index === 0) return part.toLowerCase();
      if (/^[a-z]{4}$/i.test(part)) return part[0]!.toUpperCase() + part.slice(1).toLowerCase();
      if (/^[a-z]{2}$/i.test(part)) return part.toUpperCase();
      return part;
    })
    .join('-');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Infer a capture's locale from its path: a known project locale anywhere in
 * the path wins, then a locale-named directory, then a locale token inside
 * the file name (home-fr-FR.png, home.fr.png). Returns undefined when the
 * path carries no locale signal.
 */
export function inferLocaleFromPath(
  filePath: string,
  knownLocales: string[] = [],
): string | undefined {
  const normalized = filePath.replace(/\\/g, '/').replace(/_/g, '-');

  // 1) Exact known locale anywhere in the path (known tags may be en-US style).
  const known = [...new Set(knownLocales.map(normalizeLocaleTag))].sort(
    (a, b) => b.length - a.length,
  );
  for (const tag of known) {
    const pattern = new RegExp('(^|[-/])' + escapeRegExp(tag) + '([-/.]|$)', 'i');
    if (pattern.test(normalized)) {
      return tag;
    }
  }

  const segments = normalized.split('/').filter(Boolean);

  // 2) A directory segment that is exactly a language or language-region tag.
  for (const segment of segments.slice(0, -1)) {
    const tag = normalizeLocaleTag(segment);
    if (/^[a-z]{2}(-[A-Z]{2})?$/.test(tag)) {
      return tag;
    }
  }

  // 3) A locale token inside the file name.
  const fileName = segments.at(-1) ?? '';
  const tokens = fileName
    .replace(/\.[a-z0-9]+$/i, '')
    .split(/[-.]/)
    .filter(Boolean);
  for (let i = 1; i < tokens.length; i += 1) {
    const pair = tokens[i + 1] ? tokens[i] + '-' + tokens[i + 1] : '';
    const normalizedPair = normalizeLocaleTag(pair);
    if (/^[a-z]{2}-[A-Z]{2}$/.test(normalizedPair)) {
      return normalizedPair;
    }
    if (/^[a-z]{2}$/i.test(tokens[i] ?? '')) {
      // A bare two-letter token is ambiguous (sign-in): only trust it when
      // it is the language of a known project locale.
      const lang = (tokens[i] ?? '').toLowerCase();
      const knownForLang = known.find((tag) => tag.toLowerCase().startsWith(lang + '-'));
      if (knownForLang) {
        return knownForLang;
      }
    }
  }
  return undefined;
}

/** Store locale enums live in snapshot.yaml. This function does not list tags. */
export function localeSupport(store: Store, tag: string): LocaleSupport {
  const list = loadSnapshot().store_locales?.[store];
  if (!list) {
    return 'unverified';
  }
  if (list.tags.includes(tag)) {
    return list.status === 'verified' ? 'listed' : 'unverified';
  }
  const unverified = (loadSnapshot().store_locales?.unverified_rows ?? []).some(
    (row) => row.store === store && row.status === 'unverified' && row.tags.includes(tag),
  );
  if (unverified || list.status !== 'verified') {
    return 'unverified';
  }
  return 'unsupported';
}
