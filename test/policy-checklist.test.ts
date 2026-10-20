import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { PolicyAnswers } from '../src/domain.js';
import {
  detectProject,
  runBuildMetadata,
  runOpenReview,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
  runSubmit,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const contact = { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' };
const warnings = [
  'design.tokens.inferred',
  'apple.icon.unverified_spec',
  'apple.screenshot_class.conflict',
  'privacy.permission.undeclared',
];
const answers: PolicyAnswers = {
  ageRating: { violence: 'none' },
  contentRating: { violence: 'none' },
  agreements: { paid: 'accepted' },
  exportCompliance: { encryption: 'exempt' },
  category: { apple: 'SHOPPING', google: 'SHOPPING', confirmed: true },
};

describe('console policy checklist', () => {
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

  it('names each console form on the review page and on submit, and does not post them', async () => {
    const root = await prepare(dirs);
    const first = await seal(root);
    const again = await seal(root);
    assert.equal(again.packetId, first.packetId);
    assert.deepEqual(again.manifest?.consoleChecklist, first.manifest?.consoleChecklist);
    assert.equal(first.manifest?.policyAnswers, undefined);
    assert.ok(first.packetId);
    assert.ok(first.manifest);

    const review = runOpenReview(first.packetId);
    const html = readFileSync(review.path, 'utf8');
    assert.ok(html.indexOf('id="human-steps"') < html.indexOf('id="approval"'));
    for (const name of ['Age rating', 'Play content rating', 'Agreements', 'Export compliance']) {
      assert.match(html, new RegExp(name));
    }
    assert.match(html, /policy\.category/);
    assert.match(html, /unsent until you confirm/);
    assert.match(html, /not posted/);

    const dry = await runSubmit({
      packetId: first.packetId,
      stores: ['apple', 'google'],
      dryRun: true,
      confirmSubmit: false,
      release: 'manual',
    });
    const apple = dry.results.find((result) => result.store === 'apple');
    const google = dry.results.find((result) => result.store === 'google');
    assert.ok(apple);
    assert.ok(google);
    assert.deepEqual(apple.executed, []);
    assert.deepEqual(google.executed, []);
    const appleTitles = apple.manualSteps.map((step) => step.title).join(' ');
    const googleTitles = google.manualSteps.map((step) => step.title).join(' ');
    assert.match(appleTitles, /policy\.age_rating/);
    assert.match(appleTitles, /policy\.agreements/);
    assert.match(appleTitles, /policy\.export_compliance/);
    assert.match(appleTitles, /policy\.category/);
    assert.equal(appleTitles.includes('policy.content_rating'), false);
    assert.match(googleTitles, /policy\.content_rating/);
    assert.match(googleTitles, /policy\.agreements/);
    assert.match(googleTitles, /policy\.category/);
    assert.equal(googleTitles.includes('policy.age_rating'), false);
    assert.equal(googleTitles.includes('policy.export_compliance'), false);
    assert.match(apple.manualSteps.map((step) => step.detail).join(' '), /Age rating/);
    assert.match(google.manualSteps.map((step) => step.detail).join(' '), /Play content rating/);
    assert.match(apple.manualSteps.map((step) => step.detail).join(' '), /Export compliance/);
    assert.match(google.manualSteps.map((step) => step.detail).join(' '), /Agreements/);

    const filed = await seal(root, answers);
    assert.notEqual(filed.packetId, first.packetId);
    assert.equal(filed.manifest?.policyAnswers?.category?.confirmed, true);
    assert.equal(filed.manifest?.policyAnswers?.ageRating?.violence, 'none');
    const filedHtml = readFileSync(runOpenReview(filed.packetId ?? '').path, 'utf8');
    assert.match(filedHtml, /SHOPPING/);
    assert.match(filedHtml, /not posted/);
    assert.equal(filedHtml.includes('unsent until you confirm'), false);
    const filedDry = await runSubmit({
      packetId: filed.packetId ?? '',
      stores: ['apple'],
      dryRun: true,
      confirmSubmit: false,
      release: 'manual',
    });
    const filedDetail = filedDry.results[0]?.manualSteps.map((step) => step.detail).join(' ') ?? '';
    assert.match(filedDetail, /violence=none/);
    assert.match(filedDetail, /not posted/);
    assert.match(filedDetail, /Category is confirmed/);

    const child = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: contact,
      acknowledgeWarningIds: warnings,
      parentPacketId: filed.packetId,
    });
    assert.deepEqual(child.manifest?.policyAnswers, filed.manifest?.policyAnswers);
    assert.deepEqual(child.manifest?.consoleChecklist, filed.manifest?.consoleChecklist);
  });

  it('does not put unverified policy writes in the store adapters', () => {
    const root = fileURLToPath(new URL('../src/stores/', import.meta.url));
    const apple = readFileSync(path.join(root, 'apple-submit.ts'), 'utf8');
    const play = readFileSync(path.join(root, 'play-submit.ts'), 'utf8');
    const source = `${apple}\n${play}`;
    for (const token of [
      'ageRating',
      'contentRatings',
      'exportCompliance',
      'endUserLicenseAgreement',
    ]) {
      assert.equal(source.includes(token), false, token);
    }
  });
});

async function seal(root: string, policyAnswers?: PolicyAnswers) {
  return runSeal({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
    confirmCopy: true,
    confirmPrivacy: true,
    requiresLogin: false,
    reviewContact: contact,
    acknowledgeWarningIds: warnings,
    policyAnswers,
  });
}

async function prepare(dirs: string[]): Promise<string> {
  const root = await stageFixture('react-native-basic');
  dirs.push(root);
  const captures = await mkdtemp(path.join(tmpdir(), 'policy-captures-'));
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
