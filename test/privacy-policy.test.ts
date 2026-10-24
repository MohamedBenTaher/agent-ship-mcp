import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generatePrivacyPolicy } from '../src/privacy/policy.js';

const input = {
  appName: 'Harbor',
  companyName: 'Harbor Labs',
  contactEmail: 'privacy@harbor.test',
  effectiveDate: '2026-10-24',
  practices: [
    {
      dataTypeId: 'email',
      collected: true,
      shared: false,
      linkedToUser: true,
      usedForTracking: false,
      optional: false,
      ephemeral: false,
      purposes: ['account_management' as const, 'developer_communications' as const],
    },
  ],
  permissions: [],
  encryptionInTransit: true,
  deletionMechanism: true,
};

describe('privacy policy draft', () => {
  it('generates a reviewable draft and states what is missing', () => {
    const draft = generatePrivacyPolicy(input);
    assert.match(draft.markdown, /# Privacy policy for Harbor/);
    assert.match(draft.markdown, /Harbor Labs/);
    assert.match(draft.markdown, /privacy@harbor\.test/);
    assert.match(draft.markdown, /Email/);
    assert.match(draft.markdown, /manage your account/);
    assert.match(draft.markdown, /data is encrypted in transit/);
    assert.match(draft.markdown, /not legal advice/);
    assert.match(draft.markdown, /TODO: list third-party recipients/);
    assert.match(draft.markdown, /Retention: TODO/);
  });

  it('omits the missing items once they are supplied', () => {
    const draft = generatePrivacyPolicy({
      ...input,
      retention: 'Account data is kept until the account is deleted',
      thirdParties: ['Expo push service'],
    });
    assert.doesNotMatch(draft.markdown, /Retention: TODO/);
    assert.match(draft.markdown, /Expo push service/);
    assert.equal(draft.warnings.length, 0);
  });
});
