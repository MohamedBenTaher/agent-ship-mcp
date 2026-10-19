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
    test: (text, code) => code === '401' || /\b401\b|unauthorized|invalid jwt/i.test(text),
    class: 'auth',
    summary: 'The store rejected the API credential.',
    actions: [
      {
        target: 'human',
        instruction:
          'Replace the App Store Connect key or the Play service account. Do not send an account password.',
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
    actions: matched.actions,
  };
}

export function rescueAllowed(translation: Translation): boolean {
  return translation.actions.every(
    (action) => action.resubmit && action.target !== 'build' && action.target !== 'human',
  );
}
