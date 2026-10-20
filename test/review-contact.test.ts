import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { detectProject, runBuildMetadata, runSeal } from '../src/pipeline.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('Apple review contact', () => {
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

  it('stays a draft when Apple is targeted and contact name, email, or phone is missing', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple'],
    });
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
    });
    assert.equal(sealed.manifest?.stage, 'draft');
    assert.equal(sealed.manifest?.submittable, false);
    const missing = sealed.findings.find(
      (item) => item.id === 'metadata.required.missing' && item.field === 'reviewContact',
    );
    assert.ok(missing);
    assert.equal(missing.severity, 'blocker');
    const manifest = JSON.parse(
      readFileSync(path.join(sealed.dir ?? '', 'manifest.json'), 'utf8'),
    ) as { review?: { password?: string } };
    assert.equal(manifest.review?.password, undefined);
  });
});
