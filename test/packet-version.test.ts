import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadProjectRecord, tableNames } from '../src/db.js';
import { detectProject, runSeal } from '../src/pipeline.js';
import { projectKey } from '../src/project/read.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

const PASSWORD = 's3cret-demo-value';

describe('versioned packets', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('writes the projects table and hashes font files without a secrets table', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const detected = await detectProject(root);
    assert.ok(detected.chosen);
    const row = loadProjectRecord(projectKey(root));
    assert.equal(row?.framework, 'react-native');
    assert.equal(row?.displayName, 'Harbor');
    const names = tableNames();
    assert.equal(names.includes('projects'), true);
    assert.equal(names.includes('secrets'), false);

    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: true,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      demoAccount: { username: 'ada', password: PASSWORD },
      acknowledgeWarningIds: [
        'design.tokens.inferred',
        'apple.icon.unverified_spec',
        'apple.screenshot_class.conflict',
        'privacy.permission.undeclared',
        'locale.draft_translation',
      ],
    });
    assert.ok(sealed.dir);
    const manifest = JSON.parse(readFileSync(path.join(sealed.dir, 'manifest.json'), 'utf8')) as {
      tokensHash: string;
      project: { design: { fontFiles?: Array<{ weight: number; sha256: string }> } };
    };
    const contact = readFileSync(path.join(sealed.dir, 'review-contact.json'), 'utf8');
    const manifestText = readFileSync(path.join(sealed.dir, 'manifest.json'), 'utf8');
    const files = manifest.project.design.fontFiles ?? [];
    assert.ok(files.length > 0);
    assert.equal(files[0]?.sha256.length, 64);
    assert.match(manifest.tokensHash, /^[a-f0-9]{64}$/);
    assert.equal(manifestText.includes(PASSWORD), false);
    assert.equal(manifestText.includes('node_modules'), false);
    assert.equal(contact.includes(PASSWORD), false);
    assert.match(contact, /\[redacted\]/);
  });
});
