import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainStoreError, rescueAllowed, translatorRules } from '../src/translate/translate.js';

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

  it('maps documented App Store Connect and Play failures', () => {
    const agreements = explainStoreError({
      store: 'apple',
      rawText: 'FORBIDDEN.REQUIRED_AGREEMENTS_MISSING The latest agreement has not been accepted.',
    });
    assert.equal(agreements.class, 'precondition');
    assert.equal(agreements.actions[0]?.resubmit, false);

    const review = explainStoreError({
      store: 'google',
      rawText:
        'You already have changes in review. Cancel this review or wait for it to complete before you try again.',
      code: '400',
    });
    assert.equal(review.class, 'precondition');
    assert.equal(review.summary.includes('changes in review'), true);

    const permission = explainStoreError({
      store: 'google',
      rawText: 'The caller does not have permission',
      code: '403',
    });
    assert.equal(permission.class, 'auth');
    assert.equal(rescueAllowed(permission), false);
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

  it('loads one fixture per checked-in rule', () => {
    const rules = translatorRules();
    const ids = new Set(rules.map((rule) => rule.id));
    assert.equal(ids.size, rules.length);
    assert.equal(
      rules.some((rule) => rule.class === 'policy'),
      true,
    );
    for (const rule of rules) {
      const translation = explainStoreError({
        store: 'apple',
        rawText: rule.fixture.rawText,
        code: rule.fixture.code,
      });
      assert.equal(translation.class, rule.class, rule.id);
      assert.equal(translation.summary, rule.summary, rule.id);
      assert.equal(translation.summary.includes('will be approved'), false, rule.id);
      assert.equal(translation.actions.length, rule.actions.length, rule.id);
      for (const [index, action] of rule.actions.entries()) {
        const actual = translation.actions[index];
        assert.equal(actual?.target, action.target, rule.id);
        assert.equal(actual?.resubmit, action.resubmit, rule.id);
        assert.equal(actual?.instruction, action.instruction, rule.id);
        if (action.field) {
          assert.equal(actual?.field, action.field, rule.id);
        }
      }
    }
  });

  it('treats an API 403 as auth and a letter that mentions 403 as unknown', () => {
    const status = explainStoreError({
      store: 'apple',
      rawText: '403 Forbidden',
    });
    assert.equal(status.class, 'auth');
    const coded = explainStoreError({
      store: 'google',
      rawText: 'request rejected',
      code: '403',
    });
    assert.equal(coded.class, 'auth');
    const letter = explainStoreError({
      store: 'apple',
      rawText: 'The review notes mention section 403 of an old guideline.',
    });
    assert.equal(letter.class, 'unknown');
  });
});
