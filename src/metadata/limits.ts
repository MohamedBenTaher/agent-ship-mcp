import type { Store } from '../domain.js';
import type { Snapshot } from '../snapshot.js';

const DENY = ['best', '#1', 'top', 'new', 'free', 'discount', 'sale', 'million downloads', 'no. 1'];

export function exceedsLimit(value: string, max: number): boolean {
  const codePoints = [...value].length;
  return codePoints > max || value.length > max;
}

export function fieldMaxChars(snapshot: Snapshot, store: Store, field: string): number | undefined {
  if (store === 'apple') {
    switch (field) {
      case 'name':
        return snapshot.apple.metadata.name.max_chars;
      case 'subtitle':
        return snapshot.apple.metadata.subtitle.max_chars;
      case 'promotionalText':
        return snapshot.apple.metadata.promotional_text.max_chars;
      case 'description':
        return snapshot.apple.metadata.description.max_chars;
      case 'whatsNew':
        return snapshot.apple.metadata.whats_new.max_chars;
      default:
        return undefined;
    }
  }
  switch (field) {
    case 'title':
      return snapshot.google_play.metadata.title.max_chars;
    case 'shortDescription':
      return snapshot.google_play.metadata.short_description.max_chars;
    case 'fullDescription':
      return snapshot.google_play.metadata.full_description.max_chars;
    default:
      return undefined;
  }
}

export function fieldMaxBytes(snapshot: Snapshot, store: Store, field: string): number | undefined {
  if (store === 'apple' && field === 'keywords') {
    return snapshot.apple.metadata.keywords.max_bytes;
  }
  if (store === 'apple' && field === 'reviewNotes') {
    return snapshot.apple.metadata.review_notes.max_bytes;
  }
  return undefined;
}

export function fieldTooLong(
  snapshot: Snapshot,
  store: Store,
  field: string,
  value: string,
): boolean {
  if (store === 'apple') {
    if (field === 'name') {
      return (
        exceedsLimit(value, snapshot.apple.metadata.name.max_chars) ||
        [...value].length < snapshot.apple.metadata.name.min_chars
      );
    }
    if (field === 'subtitle') {
      return exceedsLimit(value, snapshot.apple.metadata.subtitle.max_chars);
    }
    if (field === 'promotionalText') {
      return exceedsLimit(value, snapshot.apple.metadata.promotional_text.max_chars);
    }
    if (field === 'description') {
      return exceedsLimit(value, snapshot.apple.metadata.description.max_chars);
    }
    if (field === 'keywords') {
      return Buffer.byteLength(value, 'utf8') > snapshot.apple.metadata.keywords.max_bytes;
    }
    if (field === 'whatsNew') {
      return exceedsLimit(value, snapshot.apple.metadata.whats_new.max_chars);
    }
    if (field === 'reviewNotes') {
      return Buffer.byteLength(value, 'utf8') > snapshot.apple.metadata.review_notes.max_bytes;
    }
    return false;
  }
  if (field === 'title') {
    return exceedsLimit(value, snapshot.google_play.metadata.title.max_chars);
  }
  if (field === 'shortDescription') {
    return exceedsLimit(value, snapshot.google_play.metadata.short_description.max_chars);
  }
  if (field === 'fullDescription') {
    return exceedsLimit(value, snapshot.google_play.metadata.full_description.max_chars);
  }
  return false;
}

export function policyHits(value: string): string | undefined {
  for (const term of DENY) {
    if (term.includes(' ')) {
      if (value.toLowerCase().includes(term)) {
        return term;
      }
      continue;
    }
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(term)}([^\\p{L}\\p{N}]|$)`, 'iu');
    if (pattern.test(value)) {
      return term;
    }
  }
  return undefined;
}

export function titleHasEmoji(value: string): boolean {
  return /\p{Extended_Pictographic}/u.test(value);
}

export function fitKeywords(source: string, maxBytes: number, minTermChars: number): string {
  const words = source
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= minTermChars)
    .filter((word) => !policyHits(word));
  const unique: string[] = [];
  for (const word of words) {
    if (!unique.includes(word)) {
      unique.push(word);
    }
  }
  const chosen: string[] = [];
  for (const word of unique) {
    const next = [...chosen, word].join(',');
    if (Buffer.byteLength(next, 'utf8') > maxBytes) {
      break;
    }
    chosen.push(word);
  }
  return chosen.join(',');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
