import { type Store, sha256 } from '../domain.js';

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

type Rule = {
  test: (text: string, code?: string) => boolean;
  class: ErrorClass;
  summary: string;
  actions: TranslationAction[];
};

const RULES: Rule[] = [
  {
    test: (text, code) => code === 'INVALID_BINARY' || /INVALID_BINARY/.test(text),
    class: 'review_rejection',
    summary: 'The binary was rejected. Ship a new build, then point a new packet at that build id.',
    actions: [
      {
        target: 'build',
        instruction: 'Upload a new processed build. This tool does not compile the app.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text, code) => code === 'METADATA_REJECTED' || /METADATA_REJECTED/.test(text),
    class: 'review_rejection',
    summary: 'The store rejected the metadata. Change the named copy and resubmit the packet.',
    actions: [
      {
        target: 'metadata',
        instruction: 'Edit the rejected field in the copy sheet and seal a child packet.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text) => /privacy policy/i.test(text),
    class: 'validation',
    summary: 'The privacy policy URL is missing or unreachable.',
    actions: [
      {
        target: 'metadata',
        field: 'privacyPolicyUrl',
        instruction: 'Put a public privacy policy URL on the packet and resubmit.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text) => /description.{0,40}(too long|maximum|4000)/i.test(text),
    class: 'validation',
    summary: 'The description is over the store limit.',
    actions: [
      {
        target: 'metadata',
        field: 'description',
        instruction: 'Shorten the description to the snapshot limit and resubmit.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text) => /alpha|transparency|screenshot size|invalid image/i.test(text),
    class: 'asset_spec',
    summary: 'A screenshot or graphic failed the store file rules.',
    actions: [
      {
        target: 'asset',
        instruction: 'Re-render the slot at the snapshot size with no alpha, then resubmit.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text) =>
      /screenshot display type|dimensions of .{0,40}screenshot|wrong image dimension|feature graphic must be/i.test(
        text,
      ),
    class: 'asset_spec',
    summary: 'A screenshot or graphic is the wrong size for the store slot.',
    actions: [
      {
        target: 'asset',
        instruction: 'Re-render the slot at the snapshot size, then resubmit the same packet.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text) =>
      /REQUIRED_AGREEMENTS_MISSING|license agreement has not been accepted|agreements are missing/i.test(
        text,
      ),
    class: 'precondition',
    summary: 'App Store Connect agreements are incomplete.',
    actions: [
      {
        target: 'human',
        instruction:
          'Accept the agreements in App Store Connect. This tool does not accept legal agreements.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) =>
      /ENTITY_ERROR\.ATTRIBUTE\.(INVALID|REQUIRED)|is not a valid value for the specified attribute/i.test(
        text,
      ),
    class: 'validation',
    summary: 'App Store Connect rejected a field value.',
    actions: [
      {
        target: 'metadata',
        instruction: 'Correct the named field on the packet and resubmit.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text) => /STATE_ERROR|ENTITY_STATE_INVALID|not in the correct state/i.test(text),
    class: 'precondition',
    summary: 'The App Store version is not in a state that accepts this change.',
    actions: [
      {
        target: 'human',
        instruction:
          'Read the version state in App Store Connect. Do not create a second version for the same packet.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) => /CHANGES_ALREADY_IN_REVIEW|already have changes in review/i.test(text),
    class: 'precondition',
    summary: 'Google Play already has changes in review.',
    actions: [
      {
        target: 'human',
        instruction:
          'Wait for the current review to finish, or cancel it in Play Console. This submit does not cancel an in-review edit.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) =>
      /Package not found|applicationNotFound|The application could not be found/i.test(text),
    class: 'precondition',
    summary: 'Google Play has no app for this package name.',
    actions: [
      {
        target: 'human',
        instruction:
          'Create the Play app and upload one bundle in the console before submitting again.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) =>
      /version code \d+ has already been used|version code that has already been used/i.test(text),
    class: 'validation',
    summary: 'That Play version code is already used.',
    actions: [
      {
        target: 'build',
        instruction: 'Pass a new version code for a bundle that is not already on a track.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) =>
      /upload an APK or Android App Bundle|You need to upload an APK|apkNotificationMessageKey/i.test(
        text,
      ),
    class: 'precondition',
    summary: 'Play refused the edit because the app has no bundle yet.',
    actions: [
      {
        target: 'human',
        instruction: 'Upload the first app bundle in Play Console. This tool does not compile one.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) => /edit has expired|This Edit has been deleted|editExpired/i.test(text),
    class: 'transient',
    summary: 'The Play edit expired or was discarded.',
    actions: [
      {
        target: 'human',
        instruction:
          'Retry the same packet. Submit opens a fresh edit and stops if the console base has drifted.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text) => /language .{0,60} is not supported|invalid language code/i.test(text),
    class: 'validation',
    summary: 'The store does not accept that locale.',
    actions: [
      {
        target: 'metadata',
        field: 'locale',
        instruction: 'Remove the unsupported locale and resubmit.',
        resubmit: true,
      },
    ],
  },
  {
    test: (text, code) =>
      code === '401' ||
      code === '403' ||
      /\b401\b|unauthorized|invalid jwt|PERMISSION_DENIED|The caller does not have permission/i.test(
        text,
      ),
    class: 'auth',
    summary: 'The store rejected the API credential.',
    actions: [
      {
        target: 'human',
        instruction:
          'Replace the App Store Connect key or invite the Play service account. Do not send an account password.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text, code) => code === '429' || /\b429\b|rate limit/i.test(text),
    class: 'rate_limit',
    summary: 'The store rate-limited the request.',
    actions: [
      {
        target: 'human',
        instruction:
          'Retry the same packet after the Retry-After window. Do not seal a new packet.',
        resubmit: false,
      },
    ],
  },
  {
    test: (text, code) => code === '500' || code === '503' || /\b50[023]\b/.test(text),
    class: 'transient',
    summary: 'The store returned a transient error.',
    actions: [
      {
        target: 'human',
        instruction:
          'Retry the same packet. The idempotency key keeps the retry from opening a second version.',
        resubmit: false,
      },
    ],
  },
];

export function explainStoreError(input: {
  store: Store;
  rawText: string;
  code?: string;
}): Translation {
  const rawHash = sha256(input.rawText);
  const matched = RULES.find((rule) => rule.test(input.rawText, input.code));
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
