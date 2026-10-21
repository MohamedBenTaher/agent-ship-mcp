import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  detectProject,
  runBuildMetadata,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const ACK = [
  'design.tokens.inferred',
  'apple.icon.unverified_spec',
  'apple.screenshot_class.conflict',
  'privacy.permission.undeclared',
];

describe('locale gate', () => {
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

  it('warns and blocks ja on an en-US project until that locale is confirmed', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-locale-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    await detectProject(root);
    await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [
        { id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' },
        { id: 'detail', path: path.join(captures, 'two.png'), locale: 'en-US' },
      ],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'The shared list',
          subhead: 'What the household needs',
        },
        {
          captureId: 'detail',
          locale: 'en-US',
          headline: 'One item',
          subhead: 'Checked off together',
        },
      ],
    });
    await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    await runBuildMetadata({
      projectRoot: root,
      locales: ['ja'],
      stores: ['apple', 'google'],
      sourceText: 'Harbor keeps a shared list of what the household needs from the store.',
    });
    const blocked = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['ja'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: ACK,
    });
    assert.equal(blocked.manifest?.stage, 'draft');
    const draft = blocked.findings.find((item) => item.id === 'locale.draft_translation');
    assert.equal(draft?.severity, 'warning');
    assert.equal(draft?.field, 'ja');
    const googleBlock = blocked.findings.find(
      (item) =>
        item.id === 'metadata.locale.unsupported' && item.store === 'google' && item.field === 'ja',
    );
    assert.equal(googleBlock?.severity, 'blocker');
    assert.equal(
      blocked.findings.some(
        (item) =>
          item.id === 'metadata.locale.unsupported' &&
          item.store === 'apple' &&
          item.severity === 'blocker',
      ),
      false,
    );

    const confirmed = await runSeal({
      projectRoot: root,
      stores: ['apple'],
      locales: ['ja'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      confirmedLocales: ['ja'],
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: ACK,
    });
    assert.equal(
      confirmed.findings.some((item) => item.id === 'locale.draft_translation'),
      false,
    );
    assert.equal(confirmed.manifest?.stage, 'sealed');
    assert.equal(confirmed.manifest?.submittable, true);
  });

  it('blocks an unknown tag on the verified store only', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    await runBuildMetadata({
      projectRoot: root,
      locales: ['fil'],
      stores: ['apple', 'google'],
    });
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['fil'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      confirmedLocales: ['fil'],
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
    });
    const blockers = sealed.findings.filter(
      (item) => item.id === 'metadata.locale.unsupported' && item.severity === 'blocker',
    );
    assert.deepEqual(
      blockers.map((item) => item.store),
      ['apple'],
    );
    assert.equal(sealed.manifest?.stage, 'draft');
  });

  it('warns when a tag is only on an unverified locale row', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    await runBuildMetadata({
      projectRoot: root,
      locales: ['en-IN'],
      stores: ['apple'],
    });
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-IN'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      confirmedLocales: ['en-IN'],
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
    });
    const row = sealed.findings.find(
      (item) => item.id === 'metadata.locale.unsupported' && item.field === 'en-IN',
    );
    assert.equal(row?.severity, 'warning');
    assert.equal(row?.store, 'apple');
    assert.equal(
      sealed.findings.some(
        (item) => item.id === 'metadata.locale.unsupported' && item.severity === 'blocker',
      ),
      false,
    );
  });

  it('does not reuse an en-US caption for ja unless captionSharedFrom is set', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-share-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    await detectProject(root);
    const refused = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [
        { id: 'list', path: path.join(captures, 'one.png'), locale: 'ja' },
        { id: 'detail', path: path.join(captures, 'two.png'), locale: 'ja' },
      ],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'The shared list',
          subhead: 'What the household needs',
        },
        {
          captureId: 'detail',
          locale: 'en-US',
          headline: 'One item',
          subhead: 'Checked off together',
        },
      ],
    });
    assert.equal(
      refused.assets.some((asset) => asset.locale === 'ja'),
      false,
    );
    assert.equal(
      refused.findings.some((item) => item.id === 'asset.capture.missing'),
      true,
    );

    const shared = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [
        {
          id: 'list',
          path: path.join(captures, 'one.png'),
          locale: 'ja',
          captionSharedFrom: 'en-US',
        },
        {
          id: 'detail',
          path: path.join(captures, 'two.png'),
          locale: 'ja',
          captionSharedFrom: 'en-US',
        },
      ],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'The shared list',
          subhead: 'What the household needs',
        },
        {
          captureId: 'detail',
          locale: 'en-US',
          headline: 'One item',
          subhead: 'Checked off together',
        },
      ],
    });
    const ja = shared.assets.filter((asset) => asset.locale === 'ja');
    assert.ok(ja.length > 0);
    assert.equal(
      ja.every((asset) => asset.captionSharedFrom === 'en-US'),
      true,
    );
  });
});
