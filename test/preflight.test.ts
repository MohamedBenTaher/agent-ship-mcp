import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fieldTooLong, policyHits } from '../src/metadata/limits.js';
import { detectProject, runPreflight } from '../src/pipeline.js';
import { assertBlockersAreVerified } from '../src/preflight/rules.js';
import { loadSnapshot } from '../src/snapshot.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('preflight', () => {
  let home = '';
  const dirs: string[] = [];

  beforeEach(async () => {
    home = await useHome();
    dirs.push(home);
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('refuses to block on unverified snapshot rows', () => {
    assertBlockersAreVerified(loadSnapshot());
  });

  it('blocks missing privacy policy, empty purpose strings, and a missing splash', async () => {
    const root = await stageFixture('rn-gaps');
    dirs.push(root);
    await detectProject(root);
    const result = await runPreflight({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
    });
    const ids = result.findings
      .filter((item) => item.severity === 'blocker')
      .map((item) => item.id);
    assert.equal(result.ok, false);
    assert.ok(ids.includes('apple.privacy_policy_url.missing'));
    assert.ok(ids.includes('google.privacy_policy_url.missing'));
    assert.ok(ids.includes('apple.support_url.missing'));
    assert.ok(ids.includes('apple.permission_reason.missing'));
    assert.ok(ids.includes('design.splash.missing'));
    assert.ok(ids.includes('asset.play_icon'));
    const icon = result.findings.find((item) => item.id === 'apple.icon.unverified_spec');
    assert.equal(icon?.severity, 'warning');
  });

  it('passes project gates for the prepared React Native fixture', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const result = await runPreflight({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
    });
    const blockers = result.findings
      .filter((item) => item.severity === 'blocker')
      .map((item) => item.id);
    assert.deepEqual(blockers, []);
  });

  it('measures keyword limits in bytes and keeps Freezer off the denylist', () => {
    const snapshot = loadSnapshot();
    assert.equal(policyHits('Freezer inventory'), undefined);
    assert.equal(policyHits('The best list'), 'best');
    const long = `${'é'.repeat(60)},${'a'.repeat(50)}`;
    assert.equal(fieldTooLong(snapshot, 'apple', 'keywords', long), true);
  });
});
