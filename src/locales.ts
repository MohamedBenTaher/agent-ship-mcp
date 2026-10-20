import type { Store } from './domain.js';
import { loadSnapshot } from './snapshot.js';

export type LocaleSupport = 'listed' | 'unverified' | 'unsupported';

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
