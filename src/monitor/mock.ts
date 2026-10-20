import type { InternalStatus, Store } from '../domain.js';
import { mapPlayReleaseStatus } from '../stores/poll.js';
import { mapAppleState, mapGoogleState } from './machine.js';

const PLAY_RELEASES = new Set(['draft', 'inProgress', 'halted', 'completed', 'statusUnspecified']);

/** Shared comma list, or `apple=STATE|STATE,google=STATE`. */
export function mockRaw(script: string, store: Store, index: number): string {
  const trimmed = script.trim();
  const sequence = trimmed.includes('=')
    ? storeSequence(trimmed, store)
    : trimmed
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
  if (sequence.length === 0) {
    return 'local';
  }
  return sequence[Math.min(index, sequence.length - 1)] ?? 'local';
}

export function mockInternal(store: Store, raw: string): InternalStatus {
  if (store === 'apple') {
    return mapAppleState(raw);
  }
  if (PLAY_RELEASES.has(raw)) {
    return mapPlayReleaseStatus(raw);
  }
  return mapGoogleState(raw);
}

function storeSequence(script: string, store: Store): string[] {
  const entries = script
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const match = entries.find((entry) => entry.startsWith(`${store}=`));
  if (!match) {
    return [];
  }
  return match
    .slice(store.length + 1)
    .split('|')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
