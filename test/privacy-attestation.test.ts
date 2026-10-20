import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  detectProject,
  runBuildMetadata,
  runOpenReview,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const contact = { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' };
const warnings = [
  'design.tokens.inferred',
  'apple.icon.unverified_spec',
  'apple.screenshot_class.conflict',
  'privacy.permission.undeclared',
];

describe('Apple privacy attestation', () => {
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

  it('keeps the checklist unfinished until privacyAnswersEntered is set', async () => {
    const root = await prepare(dirs);
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: contact,
      acknowledgeWarningIds: warnings,
    });
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.equal(sealed.manifest?.privacy.appleAttestation, undefined);
    assert.equal(JSON.stringify(sealed.manifest).includes('attestation'), false);
    const review = runOpenReview(sealed.packetId ?? '');
    const html = readFileSync(review.path, 'utf8');
    assert.ok(html.indexOf('id="human-steps"') < html.indexOf('id="approval"'));
    assert.match(html, /privacy\.answers\.checklist/);
    assert.match(html, /privacyAnswersEntered/);
    assert.equal(html.includes('did not read the label back'), false);
    const copy = readFileSync(path.join(sealed.dir ?? '', 'copy-sheet.md'), 'utf8');
    assert.equal(copy.includes('attestation'), false);
  });

  it('records an attestation on a later seal and keeps it on a child that does not set the flag again', async () => {
    const root = await prepare(dirs);
    const first = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: contact,
      acknowledgeWarningIds: warnings,
      privacyAnswersEntered: true,
    });
    assert.equal(first.manifest?.stage, 'sealed');
    assert.equal(first.manifest?.privacy.appleAttestation?.entered, true);
    assert.match(first.manifest?.privacy.appleAttestation?.at ?? '', /^\d{4}-\d{2}-\d{2}T/);
    assert.match(JSON.stringify(first.manifest), /attestation/);
    const copy = readFileSync(path.join(first.dir ?? '', 'copy-sheet.md'), 'utf8');
    assert.match(copy, /attestation/);
    assert.match(copy, /did not read the label back/);
    const review = runOpenReview(first.packetId ?? '');
    const html = readFileSync(review.path, 'utf8');
    assert.ok(html.indexOf('id="human-steps"') < html.indexOf('id="approval"'));
    assert.match(html, /attestation/);
    assert.match(html, /did not read the label back/);

    const child = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: contact,
      acknowledgeWarningIds: warnings,
      parentPacketId: first.packetId,
    });
    assert.equal(
      child.manifest?.privacy.appleAttestation?.at,
      first.manifest?.privacy.appleAttestation?.at,
    );
    assert.equal(child.manifest?.privacy.appleAttestation?.entered, true);
  });

  it('does not name an Apple privacy write in the submit adapter', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../src/stores/apple-submit.ts', import.meta.url)),
      'utf8',
    );
    assert.equal(/appPrivacy|privacyNutrition|privacyDetails/.test(source), false);
  });
});

async function prepare(dirs: string[]): Promise<string> {
  const root = await stageFixture('react-native-basic');
  dirs.push(root);
  const captures = await mkdtemp(path.join(tmpdir(), 'attestation-captures-'));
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
  await runBuildMetadata({
    projectRoot: root,
    locales: ['en-US'],
    stores: ['apple', 'google'],
  });
  return root;
}
