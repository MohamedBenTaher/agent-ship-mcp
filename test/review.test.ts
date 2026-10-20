import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { withDb } from '../src/db.js';
import { hashManifest, type PacketManifest } from '../src/domain.js';
import {
  detectProject,
  runBuildMetadata,
  runMapDifferences,
  runOpenReview,
  runRecordReviewDecision,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
  runSubmit,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('pre-submission review', () => {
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

  it('writes a review page for a sealed packet with listing, risks, and hash', async () => {
    const sealed = await sealPrepared(dirs, true);
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.ok(sealed.packetId);
    assert.ok(sealed.manifest);
    const hash = hashManifest(sealed.manifest);
    assert.equal(hash, sealed.packetId);

    const review = runOpenReview(sealed.packetId);
    assert.equal(review.path, path.join(sealed.dir ?? '', 'review.html'));
    assert.equal(review.url.startsWith('file:'), true);
    const html = readFileSync(review.path, 'utf8');

    assert.match(html, /id="risks"/);
    assert.match(html, /id="privacy"/);
    assert.match(html, /id="approval"/);
    assert.match(html, /Harbor/);
    assert.match(html, /1\.4\.0/);
    assert.match(html, />12</);
    assert.match(html, /Harbor keeps a shared list/);
    assert.match(html, /Keywords/);
    assert.match(html, /Categories/);
    assert.match(html, /Not in this packet/);
    assert.match(html, /https:\/\/example\.com\/privacy/);
    assert.match(html, /https:\/\/example\.com\/support/);
    assert.match(html, /apple\.screenshot_class\.conflict/);
    assert.match(html, /Confirm the required class against a real App Store Connect draft/);
    assert.match(html, /coarse_location/);
    assert.match(html, /class="badge unverified"/);
    assert.match(html, /class="badge verified"/);
    assert.match(html, /privacy_crosswalk_unverified_rows/);
    assert.match(html, new RegExp(hash));
    assert.match(html, /content hash equals the packet id/);
    assert.match(html, /record_review_decision/);
    assert.match(html, /packetHash/);
    assert.equal(html.includes('NOT SUBMITTABLE'), false);
    assert.equal(/<(script|link|img)\b[^>]*\b(?:src|href)\s*=\s*["']https?:/i.test(html), false);
    assert.equal(html.includes('cdn'), false);

    for (const asset of sealed.manifest.assets) {
      assert.match(html, new RegExp(escapeRegExp(`${asset.width}×${asset.height}`)));
      assert.match(html, new RegExp(`src="${escapeRegExp(asset.path)}"`));
    }
    assert.equal(
      sealed.manifest.assets.some((asset) => asset.slot === 'play.feature_graphic'),
      true,
    );
    assert.equal(
      sealed.manifest.assets.some((asset) => asset.slot === 'play.icon'),
      true,
    );
  });

  it('writes a draft review page that says NOT SUBMITTABLE', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
    const draft = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: false,
      confirmPrivacy: false,
      requiresLogin: false,
    });
    assert.equal(draft.manifest?.stage, 'draft');
    assert.equal(draft.manifest?.submittable, false);
    assert.ok(draft.packetId);
    const review = runOpenReview(draft.packetId);
    const html = readFileSync(review.path, 'utf8');
    assert.match(html, /NOT SUBMITTABLE/);
    assert.match(html, /id="risks"/);
    assert.match(html, /packet\.confirm\.missing/);
    assert.match(html, /Show the drafts and set confirmCopy and confirmPrivacy/);
    assert.match(html, new RegExp(hashManifest(draft.manifest as PacketManifest)));
  });

  it('requires approval of the current packet hash before a confirmed submit', async () => {
    const sealed = await sealPrepared(dirs, false);
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.ok(sealed.packetId);
    assert.ok(sealed.manifest);
    const packetId = sealed.packetId;
    const hash = hashManifest(sealed.manifest);
    assert.equal(hash, packetId);

    const dry = await runSubmit({
      packetId,
      stores: ['apple', 'google'],
      dryRun: true,
      confirmSubmit: false,
      release: 'manual',
    });
    assert.equal(dry.results[0]?.status, 'sealed');
    assert.equal(dry.results[0]?.dryRun, true);
    assert.deepEqual(dry.results[0]?.executed, []);

    const blocked = await runSubmit({
      packetId,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
    });
    for (const result of blocked.results) {
      assert.equal(result.status, 'needs_human');
      assert.equal(result.dryRun, false);
      assert.deepEqual(result.executed, []);
      const step = result.manualSteps.find((item) => item.title === 'review.approval.missing');
      assert.ok(step);
      assert.match(step.detail, new RegExp(hash));
      assert.match(step.detail, /record_review_decision/);
    }

    const rejected = runRecordReviewDecision({
      packetId,
      decision: 'rejected',
      packetHash: hash,
    });
    assert.equal(rejected.matchesCurrent, true);
    const rejectedSubmit = await runSubmit({
      packetId,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
    });
    for (const result of rejectedSubmit.results) {
      assert.equal(result.status, 'needs_human');
      assert.deepEqual(result.executed, []);
      assert.equal(
        result.manualSteps.some((step) => step.title === 'review.approval.rejected'),
        true,
      );
    }

    const recorded = runRecordReviewDecision({
      packetId,
      decision: 'approved',
      packetHash: hash,
    });
    assert.equal(recorded.matchesCurrent, true);
    assert.equal(recorded.decision, 'approved');
    assert.ok(recorded.recordedAt);
    const decisionFile = JSON.parse(
      readFileSync(path.join(sealed.dir ?? '', 'review-decision.json'), 'utf8'),
    ) as { decisions: Array<{ packetHash: string; decision: string }> };
    assert.equal(decisionFile.decisions[0]?.packetHash, hash);
    assert.equal(decisionFile.decisions[0]?.decision, 'approved');

    const cleared = await runSubmit({
      packetId,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
    });
    for (const result of cleared.results) {
      assert.equal(result.status, 'needs_human');
      assert.deepEqual(result.executed, []);
      assert.equal(
        result.manualSteps.some((step) => step.title.startsWith('review.approval')),
        false,
      );
      assert.equal(
        result.manualSteps.some((step) => step.title === 'Credentials needed'),
        true,
      );
    }

    mutateListing(packetId, 'Mutated Harbor');
    const mutated = await runSubmit({
      packetId,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
    });
    for (const result of mutated.results) {
      assert.equal(result.status, 'needs_human');
      assert.deepEqual(result.executed, []);
      const step = result.manualSteps.find((item) => item.title === 'review.approval.mismatch');
      assert.ok(step);
      assert.match(step.detail, /void/);
      assert.equal(step.detail.includes(hash), true);
    }

    const current = hashManifest(
      JSON.parse(
        readFileSync(path.join(sealed.dir ?? '', 'manifest.json'), 'utf8'),
      ) as PacketManifest,
    );
    // The on-disk manifest is unchanged. Submit reads the stored row, which was mutated.
    assert.equal(current, hash);
    const loadedHash = hashOfStoredPacket(packetId);
    assert.notEqual(loadedHash, hash);

    const rerecorded = runRecordReviewDecision({
      packetId,
      decision: 'approved',
      packetHash: loadedHash,
    });
    assert.equal(rerecorded.matchesCurrent, true);
    const again = await runSubmit({
      packetId,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
    });
    for (const result of again.results) {
      assert.equal(
        result.manualSteps.some((step) => step.title.startsWith('review.approval')),
        false,
      );
      assert.deepEqual(result.executed, []);
    }
  });

  it('refuses a missing packet id', () => {
    assert.throws(() => runOpenReview('missing-packet'), /No packet missing-packet/);
    assert.throws(
      () =>
        runRecordReviewDecision({
          packetId: 'missing-packet',
          decision: 'approved',
          packetHash: 'abc',
        }),
      /No packet missing-packet/,
    );
  });
});

async function sealPrepared(
  dirs: string[],
  withUnverifiedPractice: boolean,
): Promise<{ packetId?: string; dir?: string; manifest?: PacketManifest }> {
  const root = await stageFixture('react-native-basic');
  dirs.push(root);
  const captures = await mkdtemp(path.join(tmpdir(), 'review-captures-'));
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
  if (withUnverifiedPractice) {
    runMapDifferences({
      projectRoot: root,
      practices: [practice('email'), practice('coarse_location')],
    });
  }
  return runSeal({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
    confirmCopy: true,
    confirmPrivacy: true,
    requiresLogin: false,
    reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
  });
}

function practice(dataTypeId: string) {
  return {
    dataTypeId,
    collected: true,
    shared: false,
    linkedToUser: true,
    usedForTracking: false,
    optional: false,
    ephemeral: false,
    purposes: ['app_functionality' as const],
  };
}

function mutateListing(packetId: string, name: string): void {
  withDb((db) => {
    const row = db.prepare('select manifest_json from packets where id = ?').get(packetId) as
      | { manifest_json: string }
      | undefined;
    if (!row) {
      throw new Error(`No packet ${packetId}`);
    }
    const manifest = JSON.parse(row.manifest_json) as PacketManifest;
    const fields = manifest.metadata.apple?.['en-US'];
    if (!fields) {
      throw new Error('Apple listing is missing');
    }
    fields.name = name;
    db.prepare('update packets set manifest_json = ? where id = ?').run(
      JSON.stringify(manifest),
      packetId,
    );
  });
}

function hashOfStoredPacket(packetId: string): string {
  return withDb((db) => {
    const row = db.prepare('select manifest_json from packets where id = ?').get(packetId) as
      | { manifest_json: string }
      | undefined;
    if (!row) {
      throw new Error(`No packet ${packetId}`);
    }
    return hashManifest(JSON.parse(row.manifest_json) as PacketManifest);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
