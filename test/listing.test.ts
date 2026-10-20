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

describe('listing seal', () => {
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

  it('stays a draft when confirmCopy is set and build_metadata was not called', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
    });
    assert.equal(sealed.manifest?.stage, 'draft');
    assert.equal(sealed.manifest?.submittable, false);
    assert.equal(
      sealed.findings.some(
        (item) => item.id === 'metadata.copy.ungrounded' || item.id === 'metadata.required.missing',
      ),
      true,
    );
  });

  it('omits whats new until a changelog is supplied, and a prepared fixture still seals', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-listing-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    await detectProject(root);
    await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple', 'google'],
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
    const first = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
    const apple = first.drafts.find((draft) => draft.store === 'apple');
    assert.equal(Object.hasOwn(apple?.fields ?? {}, 'whatsNew'), false);
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: ACK,
    });
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.equal(sealed.manifest?.metadata.apple?.['en-US']?.whatsNew, undefined);

    const updated = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple'],
      changelog: 'Shared lists now sync overnight.',
    });
    assert.equal(
      updated.drafts.find((draft) => draft.store === 'apple')?.fields.whatsNew,
      'Shared lists now sync overnight.',
    );
  });

  it('blocks a targeted locale that has no draft', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['google'],
    });
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['google'],
      locales: ['en-US', 'fr-FR'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
    });
    assert.equal(sealed.manifest?.stage, 'draft');
    const missing = sealed.findings.find(
      (item) => item.id === 'metadata.copy.ungrounded' && item.field === 'fr-FR',
    );
    assert.equal(missing?.store, 'google');
  });
});
