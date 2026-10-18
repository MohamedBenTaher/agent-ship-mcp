import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainStoreError, rescueAllowed } from '../src/translate/translate.js';

describe('error translation', () => {
  it('routes a binary rejection to a new build and blocks rescue', () => {
    const translation = explainStoreError({
      store: 'apple',
      rawText: 'INVALID_BINARY The uploaded build is not valid.',
      code: 'INVALID_BINARY',
    });
    assert.equal(translation.class, 'review_rejection');
    assert.equal(translation.actions[0]?.target, 'build');
    assert.equal(translation.actions[0]?.resubmit, false);
    assert.equal(rescueAllowed(translation), false);
  });

  it('routes metadata rejection to a packet change', () => {
    const translation = explainStoreError({
      store: 'apple',
      rawText: 'METADATA_REJECTED The description is too long for the 4000 character limit.',
    });
    assert.equal(translation.actions[0]?.resubmit, true);
    assert.equal(rescueAllowed(translation), true);
  });

  it('leaves an unseen message unknown', () => {
    const translation = explainStoreError({
      store: 'google',
      rawText: 'Something about a purple policy nobody has seen.',
    });
    assert.equal(translation.class, 'unknown');
    assert.equal(rescueAllowed(translation), false);
    assert.equal(translation.summary.includes('will be approved'), false);
  });
});
