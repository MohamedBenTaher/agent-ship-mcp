import { createHash } from 'node:crypto';
import type { MetadataDraft, Project, Store } from '../domain.js';
import { loadSnapshot } from '../snapshot.js';
import { fitKeywords } from './limits.js';

export function buildMetadata(input: {
  project: Project;
  locales: string[];
  stores: Store[];
  sourceText?: string;
  /** Included as Apple what's new. Omitted on the first version, when this is empty. */
  changelog?: string;
}): { drafts: MetadataDraft[]; groundedIn: string[] } {
  const snapshot = loadSnapshot();
  const groundedIn = grounding(input.project, input.sourceText);
  const source = input.sourceText?.trim() || input.project.description?.trim() || '';
  const drafts: MetadataDraft[] = [];
  for (const store of input.stores) {
    for (const locale of input.locales) {
      const fields =
        store === 'apple'
          ? appleFields(
              input.project,
              source,
              snapshot.apple.metadata.keywords.max_bytes,
              snapshot.apple.metadata.keywords.each_term_min_chars,
              input.changelog,
            )
          : googleFields(input.project, source);
      drafts.push({ store, locale, fields, groundedIn: source ? groundedIn : [] });
    }
  }
  return { drafts, groundedIn };
}

function grounding(project: Project, sourceText: string | undefined): string[] {
  if (sourceText?.trim()) {
    return ['user'];
  }
  if (project.description?.trim()) {
    return [project.framework === 'flutter' ? 'pubspec.yaml' : 'project-description'];
  }
  return [];
}

function appleFields(
  project: Project,
  source: string,
  maxBytes: number,
  minTerm: number,
  changelog: string | undefined,
): Record<string, string> {
  const fields: Record<string, string> = {
    name: project.identity.displayName,
    subtitle: firstSentence(source).slice(0, 30),
    description: source,
    keywords: fitKeywords(source, maxBytes, minTerm),
    supportUrl: project.storeHints.supportUrl ?? '',
    privacyPolicyUrl: project.storeHints.privacyPolicyUrl ?? '',
    copyright: project.storeHints.copyright ?? '',
  };
  const whatsNew = changelog?.trim();
  if (whatsNew) {
    fields.whatsNew = whatsNew;
  }
  if (project.storeHints.marketingUrl) {
    fields.marketingUrl = project.storeHints.marketingUrl;
  }
  return fields;
}

function googleFields(project: Project, source: string): Record<string, string> {
  return {
    title: project.identity.displayName,
    shortDescription: firstSentence(source).slice(0, 80),
    fullDescription: source,
    privacyPolicyUrl: project.storeHints.privacyPolicyUrl ?? '',
  };
}

function firstSentence(source: string): string {
  const sentence = source.split(/(?<=\.)\s/)[0] ?? source;
  return sentence.replace(/\s+/g, ' ').trim();
}

export function draftsHash(drafts: MetadataDraft[]): string {
  return createHash('sha256').update(JSON.stringify(drafts)).digest('hex');
}
