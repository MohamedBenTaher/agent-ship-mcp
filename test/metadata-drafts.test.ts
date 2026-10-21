import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { detectProject, runBuildMetadata, runSeal } from '../src/pipeline.js';
import { loadSnapshot } from '../src/snapshot.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('metadata drafts', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('drafts promotional text and review notes, and omits what is new without a changelog', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const snapshot = loadSnapshot();
    const drafts = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
    const apple = drafts.drafts.find(
      (draft) => draft.store === 'apple' && draft.locale === 'en-US',
    );
    assert.ok(apple);
    assert.equal(Object.hasOwn(apple.fields, 'whatsNew'), false);
    assert.ok(apple.fields.promotionalText);
    assert.ok(apple.fields.reviewNotes);
    assert.ok(
      [...apple.fields.promotionalText].length <=
        snapshot.apple.metadata.promotional_text.max_chars,
    );
    assert.ok(
      Buffer.byteLength(apple.fields.reviewNotes, 'utf8') <=
        snapshot.apple.metadata.review_notes.max_bytes,
    );
    assert.equal(apple.fields.promotionalText.includes('Harbor keeps a shared list'), true);
    assert.equal(apple.groundedIn.includes('project-description'), true);

    const withLog = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple'],
      changelog: 'Fixes the list sync.',
    });
    assert.equal(
      withLog.drafts.find((draft) => draft.store === 'apple')?.fields.whatsNew,
      'Fixes the list sync.',
    );
  });

  it('does not copy the primary paragraph onto another requested locale', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    mkdirSync(path.join(root, 'locales'), { recursive: true });
    writeFileSync(
      path.join(root, 'locales', 'ja.json'),
      JSON.stringify({ description: '世帯の共有リストです。' }),
    );
    const app = JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8')) as {
      expo: { locales?: Record<string, string> };
    };
    app.expo.locales = { ja: './locales/ja.json' };
    writeFileSync(path.join(root, 'app.json'), `${JSON.stringify(app, null, 2)}\n`);
    await detectProject(root);
    const drafts = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US', 'ja'],
      stores: ['apple'],
    });
    const english = drafts.drafts.find((draft) => draft.locale === 'en-US');
    const japanese = drafts.drafts.find((draft) => draft.locale === 'ja');
    assert.equal(english?.fields.description.includes('shared list'), true);
    assert.equal(japanese?.fields.description, '世帯の共有リストです。');
    assert.equal(japanese?.fields.description.includes('shared list'), false);
    assert.equal(japanese?.fields.promotionalText, '世帯の共有リストです。');
    assert.deepEqual(japanese?.groundedIn, ['locales/ja.json']);
  });

  it('leaves a requested locale empty when the project has no text for it', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const drafts = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US', 'ja'],
      stores: ['apple', 'google'],
    });
    const japanese = drafts.drafts.find(
      (draft) => draft.store === 'apple' && draft.locale === 'ja',
    );
    const english = drafts.drafts.find(
      (draft) => draft.store === 'google' && draft.locale === 'en-US',
    );
    assert.equal(japanese?.fields.description, '');
    assert.deepEqual(japanese?.groundedIn, []);
    assert.equal(english?.fields.fullDescription.includes('shared list'), true);
    assert.equal(japanese?.fields.description === english?.fields.fullDescription, false);
  });

  it('stays a draft when no listing was built, and still requires an Apple review contact', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const empty = await runSeal({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
    });
    assert.equal(empty.manifest?.stage, 'draft');
    assert.equal(
      empty.findings.some((item) => item.id === 'metadata.copy.ungrounded'),
      true,
    );
    assert.equal(
      empty.findings.some(
        (item) => item.id === 'metadata.required.missing' && item.field === 'reviewContact',
      ),
      true,
    );
  });
});
