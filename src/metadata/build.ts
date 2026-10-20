import { createHash } from 'node:crypto';
import type { MetadataDraft, Project, Store } from '../domain.js';
import { loadSnapshot } from '../snapshot.js';
import { fitKeywords } from './limits.js';
import { readLocaleText } from './locale-copy.js';

export function buildMetadata(input: {
  project: Project;
  locales: string[];
  stores: Store[];
  sourceText?: string;
  /** Included as Apple what's new. Omitted on the first version, when this is empty. */
  changelog?: string;
}): { drafts: MetadataDraft[]; groundedIn: string[] } {
  const snapshot = loadSnapshot();
  const drafts: MetadataDraft[] = [];
  const grounded = new Set<string>();
  for (const store of input.stores) {
    for (const locale of input.locales) {
      const copy = copyForLocale(input.project, locale, input.locales, input.sourceText);
      for (const label of copy.groundedIn) {
        grounded.add(label);
      }
      const fields =
        store === 'apple'
          ? appleFields(
              input.project,
              copy.text,
              snapshot.apple.metadata.promotional_text.max_chars,
              snapshot.apple.metadata.review_notes.max_bytes,
              snapshot.apple.metadata.keywords.max_bytes,
              snapshot.apple.metadata.keywords.each_term_min_chars,
              snapshot.apple.metadata.subtitle.max_chars,
              input.changelog,
            )
          : googleFields(
              input.project,
              copy.text,
              snapshot.google_play.metadata.short_description.max_chars,
            );
      drafts.push({ store, locale, fields, groundedIn: copy.text ? copy.groundedIn : [] });
    }
  }
  return { drafts, groundedIn: [...grounded] };
}

function copyForLocale(
  project: Project,
  locale: string,
  requested: string[],
  sourceText: string | undefined,
): { text: string; groundedIn: string[] } {
  const own = readLocaleText(project.root, locale);
  if (own) {
    return { text: own.text, groundedIn: [own.source] };
  }
  const primary = project.locales[0];
  const onlyThisLocale = requested.length === 1 && requested[0] === locale;
  const supplied = sourceText?.trim() ?? '';
  if (supplied && (locale === primary || onlyThisLocale)) {
    return { text: supplied, groundedIn: ['user'] };
  }
  if (locale === primary) {
    const description = project.description?.trim() ?? '';
    if (description) {
      return {
        text: description,
        groundedIn: [project.framework === 'flutter' ? 'pubspec.yaml' : 'project-description'],
      };
    }
  }
  return { text: '', groundedIn: [] };
}

function appleFields(
  project: Project,
  source: string,
  promotionalMax: number,
  reviewNotesMaxBytes: number,
  maxBytes: number,
  minTerm: number,
  subtitleMax: number,
  changelog: string | undefined,
): Record<string, string> {
  const fields: Record<string, string> = {
    name: project.identity.displayName,
    subtitle: clipChars(firstSentence(source), subtitleMax),
    description: source,
    keywords: fitKeywords(source, maxBytes, minTerm),
    supportUrl: project.storeHints.supportUrl ?? '',
    privacyPolicyUrl: project.storeHints.privacyPolicyUrl ?? '',
    copyright: project.storeHints.copyright ?? '',
  };
  const promotional = clipChars(firstSentence(source), promotionalMax);
  if (promotional) {
    fields.promotionalText = promotional;
  }
  const notes = clipBytes(source, reviewNotesMaxBytes);
  if (notes) {
    fields.reviewNotes = notes;
  }
  const whatsNew = changelog?.trim();
  if (whatsNew) {
    fields.whatsNew = whatsNew;
  }
  if (project.storeHints.marketingUrl) {
    fields.marketingUrl = project.storeHints.marketingUrl;
  }
  return fields;
}

function googleFields(project: Project, source: string, shortMax: number): Record<string, string> {
  return {
    title: project.identity.displayName,
    shortDescription: clipChars(firstSentence(source), shortMax),
    fullDescription: source,
    privacyPolicyUrl: project.storeHints.privacyPolicyUrl ?? '',
  };
}

function clipChars(value: string, max: number): string {
  return [...value].slice(0, max).join('');
}

function clipBytes(value: string, maxBytes: number): string {
  let used = 0;
  let end = 0;
  for (const char of value) {
    const next = used + Buffer.byteLength(char, 'utf8');
    if (next > maxBytes) {
      break;
    }
    used = next;
    end += char.length;
  }
  return value.slice(0, end);
}

function firstSentence(source: string): string {
  const sentence = source.split(/(?<=\.)\s/)[0] ?? source;
  return sentence.replace(/\s+/g, ' ').trim();
}

export function draftsHash(drafts: MetadataDraft[]): string {
  return createHash('sha256').update(JSON.stringify(drafts)).digest('hex');
}
