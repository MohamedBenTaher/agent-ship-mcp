import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNever, type Store, sha256 } from '../domain.js';

export type ErrorClass =
  | 'auth'
  | 'precondition'
  | 'validation'
  | 'asset_spec'
  | 'policy'
  | 'review_rejection'
  | 'rate_limit'
  | 'transient'
  | 'unknown';

export type TranslationAction = {
  target: 'metadata' | 'asset' | 'privacy' | 'build' | 'human';
  field?: string;
  instruction: string;
  resubmit: boolean;
};

export type Translation = {
  store: Store;
  class: ErrorClass;
  summary: string;
  rawHash: string;
  actions: TranslationAction[];
};

export type TranslatorRule = {
  id: string;
  class: ErrorClass;
  summary: string;
  codes?: string[];
  patterns?: string[];
  actions: TranslationAction[];
  fixture: { rawText: string; code?: string };
};

const TARGETS = ['metadata', 'asset', 'privacy', 'build', 'human'] as const;

let cached: TranslatorRule[] | undefined;

export function translatorRules(): TranslatorRule[] {
  if (!cached) {
    cached = loadTranslatorRules();
  }
  return cached;
}

function rulesPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../docs/requirements/translator-rules.json');
}

function loadTranslatorRules(): TranslatorRule[] {
  const parsed = JSON.parse(readFileSync(rulesPath(), 'utf8')) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('translator-rules.json must be a non-empty array');
  }
  return parsed.map((item) => parseRule(item));
}

function parseRule(value: unknown): TranslatorRule {
  const record = asRecord(value);
  if (!record) {
    throw new Error('translator rule must be an object');
  }
  const id = requiredString(record, 'id');
  const fixture = asRecord(record.fixture);
  const rawText = fixture ? requiredString(fixture, 'rawText') : '';
  if (!fixture || rawText.length === 0) {
    throw new Error(`translator rule ${id} needs a fixture rawText`);
  }
  const code = fixture.code;
  return {
    id,
    class: knownClass(requiredString(record, 'class')),
    summary: requiredString(record, 'summary'),
    codes: stringList(record.codes),
    patterns: stringList(record.patterns),
    actions: actionList(record.actions, id),
    fixture: {
      rawText,
      ...(typeof code === 'string' ? { code } : {}),
    },
  };
}

function knownClass(value: string): ErrorClass {
  switch (value) {
    case 'auth':
    case 'precondition':
    case 'validation':
    case 'asset_spec':
    case 'policy':
    case 'review_rejection':
    case 'rate_limit':
    case 'transient':
    case 'unknown':
      return value;
    default:
      return assertNever(value as never, 'translator class');
  }
}

function actionList(value: unknown, id: string): TranslationAction[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`translator rule ${id} needs actions`);
  }
  return value.map((item) => {
    const record = asRecord(item);
    if (!record) {
      throw new Error(`translator rule ${id} has an action that is not an object`);
    }
    const target = requiredString(record, 'target');
    if (!TARGETS.includes(target as (typeof TARGETS)[number])) {
      throw new Error(`translator rule ${id} has target ${target}`);
    }
    const field = record.field;
    return {
      target: target as TranslationAction['target'],
      ...(typeof field === 'string' ? { field } : {}),
      instruction: requiredString(record, 'instruction'),
      resubmit: record.resubmit === true,
    };
  });
}

function stringList(value: unknown): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error('translator rule codes and patterns must be string arrays');
  }
  return value as string[];
}

function requiredString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`translator rule is missing ${key}`);
  }
  return value;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function ruleMatches(rule: TranslatorRule, text: string, code: string | undefined): boolean {
  if (code && rule.codes?.includes(code)) {
    return true;
  }
  return (rule.patterns ?? []).some((pattern) => new RegExp(pattern, 'i').test(text));
}

export function explainStoreError(input: {
  store: Store;
  rawText: string;
  code?: string;
}): Translation {
  const rawHash = sha256(input.rawText);
  const matched = translatorRules().find((rule) => ruleMatches(rule, input.rawText, input.code));
  if (!matched) {
    return {
      store: input.store,
      class: 'unknown',
      summary: 'This message is not in the translator table. A person needs to read it.',
      rawHash,
      actions: [
        {
          target: 'human',
          instruction:
            'Read the store message and decide the change. The first sighting of a message stays unknown.',
          resubmit: false,
        },
      ],
    };
  }
  return {
    store: input.store,
    class: matched.class,
    summary: matched.summary,
    rawHash,
    actions: matched.actions.map((action) => nameMetadataField(action, input.rawText)),
  };
}

const FIELD_PHRASES: ReadonlyArray<{ field: string; phrases: readonly string[] }> = [
  { field: 'privacyPolicyUrl', phrases: ['privacy policy url', 'privacy policy'] },
  { field: 'promotionalText', phrases: ['promotional text'] },
  { field: 'shortDescription', phrases: ['short description'] },
  { field: 'fullDescription', phrases: ['full description'] },
  { field: 'whatsNew', phrases: ["what's new", 'whats new'] },
  { field: 'supportUrl', phrases: ['support url'] },
  { field: 'description', phrases: ['description'] },
  { field: 'keywords', phrases: ['keywords', 'keyword'] },
  { field: 'subtitle', phrases: ['subtitle'] },
  { field: 'copyright', phrases: ['copyright'] },
  { field: 'title', phrases: ['title'] },
  { field: 'name', phrases: ['name'] },
  { field: 'locale', phrases: ['locale', 'language code'] },
];

function nameMetadataField(action: TranslationAction, rawText: string): TranslationAction {
  if (action.target !== 'metadata' || action.field) {
    return action;
  }
  const field = metadataFieldMentioned(`${rawText}\n${action.instruction}`);
  if (!field) {
    return action;
  }
  return { ...action, field };
}

export function metadataFieldMentioned(text: string): string | undefined {
  for (const entry of FIELD_PHRASES) {
    for (const phrase of entry.phrases) {
      if (mentionsPhrase(text, phrase)) {
        return entry.field;
      }
    }
  }
  return undefined;
}

function mentionsPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
}

export function rescueAllowed(translation: Translation): boolean {
  return translation.actions.every(
    (action) => action.resubmit && action.target !== 'build' && action.target !== 'human',
  );
}
