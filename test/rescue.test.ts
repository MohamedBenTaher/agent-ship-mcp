import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { listReviewDecisions, listSubmitSteps, loadPacket } from '../src/db.js';
import type { Asset, DataPractice } from '../src/domain.js';
import {
  detectProject,
  runBuildMetadata,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runRescue,
  runSeal,
  runSubmit,
} from '../src/pipeline.js';
import { applyRescueEdits } from '../src/rescue/apply.js';
import { packetContentHash, recordReviewDecision } from '../src/review/decision.js';
import { loadSnapshot, pair } from '../src/snapshot.js';
import type { HttpClient } from '../src/stores/http.js';
import { explainStoreError } from '../src/translate/translate.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const METADATA = 'METADATA_REJECTED Please shorten the description.';

describe('rescue edits', () => {
  it('flattens an out-of-spec asset and toggles the named privacy practice', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'rescue-asset-'));
    const source = path.join(dir, 'phone.png');
    await sharp({
      create: { width: 20, height: 20, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } },
    })
      .png()
      .toFile(source);
    const asset: Asset = {
      slot: 'play.phone',
      locale: 'en-US',
      path: source,
      sha256: 'old',
      width: 20,
      height: 20,
      format: 'png',
      hasAlpha: true,
      captureIds: ['list'],
    };
    const practice: DataPractice = {
      dataTypeId: 'email',
      collected: true,
      shared: false,
      linkedToUser: true,
      usedForTracking: false,
      optional: false,
      ephemeral: false,
      purposes: ['app_functionality'],
    };
    const edited = await applyRescueEdits({
      store: 'google',
      rawText: 'invalid image alpha',
      actions: [
        {
          target: 'asset',
          instruction: 'Re-render the slot at the snapshot size with no alpha, then resubmit.',
          resubmit: true,
        },
        {
          target: 'privacy',
          field: 'email',
          instruction: 'Mark email optional and resubmit.',
          resubmit: true,
        },
      ],
      drafts: [],
      assets: [asset],
      practices: [practice],
      locales: ['en-US'],
    });
    const phone = edited.assets[0];
    assert.ok(phone);
    const snapshot = loadSnapshot();
    const size = pair(snapshot.implementation_choices.play_phone_screenshot_px, 'phone');
    assert.deepEqual([phone.width, phone.height], size);
    assert.equal(phone.hasAlpha, false);
    assert.notEqual(phone.sha256, asset.sha256);
    assert.equal(edited.practices[0]?.optional, true);
    assert.equal(edited.practices[0]?.dataTypeId, 'email');
    await cleanup(dir);
  });

  it('names the description field on a metadata rejection', () => {
    const translation = explainStoreError({ store: 'apple', rawText: METADATA });
    assert.equal(translation.actions[0]?.target, 'metadata');
    assert.equal(translation.actions[0]?.field, 'description');
    assert.equal(translation.actions[0]?.resubmit, true);
  });
});

describe('rescue loop', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('applies the named field, refuses binary and unknown, and stops at three children', async () => {
    const sealed = await sealHarbor(dirs);
    const parent = loadPacket(sealed.packetId ?? '');
    assert.ok(parent);
    assert.equal(parent.manifest.stage, 'sealed');
    const before = parent.manifest.metadata.apple?.['en-US']?.description ?? '';
    assert.ok(before.length > 0);

    recordReviewDecision(parent.manifest, {
      decision: 'approved',
      packetHash: packetContentHash(parent.manifest),
    });

    const first = await runRescue({
      packetId: parent.manifest.id,
      store: 'apple',
      rawText: METADATA,
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.ok(first.packetId);
    assert.notEqual(first.packetId, parent.manifest.id);
    const child = loadPacket(first.packetId);
    assert.ok(child);
    assert.equal(child.manifest.stage, 'sealed');
    assert.equal(child.manifest.submittable, true);
    assert.equal(child.manifest.parentId, parent.manifest.id);
    assert.equal(child.manifest.revision, parent.manifest.revision + 1);
    const after = child.manifest.metadata.apple?.['en-US']?.description ?? '';
    assert.notEqual(after, before);
    assert.ok(after.length > 0);
    assert.equal(listSubmitSteps(child.manifest.id).length, 0);
    assert.equal(listReviewDecisions(child.manifest.id).length, 0);
    assert.equal(JSON.stringify(child.manifest).includes('s3cret-password'), false);
    assert.equal(JSON.stringify(first).includes('s3cret-password'), false);

    const http: HttpClient = async () => {
      throw new Error('store was called');
    };
    const submitted = await runSubmit({
      packetId: child.manifest.id,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    assert.equal(submitted.results[0]?.status, 'needs_human');
    assert.deepEqual(submitted.results[0]?.executed, []);
    assert.equal(submitted.results[0]?.manualSteps[0]?.title, 'review.approval.missing');
    assert.equal(JSON.stringify(submitted).includes('s3cret-password'), false);

    const binary = await runRescue({
      packetId: parent.manifest.id,
      store: 'apple',
      rawText: 'INVALID_BINARY',
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.equal(binary.packetId, undefined);
    assert.ok(binary.stopped);
    assert.notEqual(binary.stopped?.reason, 'rescue.limit');

    const unknown = await runRescue({
      packetId: parent.manifest.id,
      store: 'apple',
      rawText: 'Something about a purple policy nobody has seen.',
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.equal(unknown.packetId, undefined);
    assert.equal(unknown.stopped?.translation.class, 'unknown');

    let current = child.manifest.id;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const rescued = await runRescue({
        packetId: current,
        store: 'apple',
        rawText: METADATA,
        confirmCopy: true,
        confirmPrivacy: true,
      });
      assert.ok(rescued.packetId);
      assert.notEqual(rescued.packetId, current);
      const next = loadPacket(rescued.packetId);
      assert.equal(next?.manifest.stage, 'sealed');
      current = rescued.packetId;
    }

    const limited = await runRescue({
      packetId: current,
      store: 'apple',
      rawText: METADATA,
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.equal(limited.packetId, undefined);
    assert.equal(limited.stopped?.reason, 'rescue.limit');

    const fromOriginal = await runRescue({
      packetId: parent.manifest.id,
      store: 'apple',
      rawText: METADATA,
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.equal(fromOriginal.packetId, undefined);
    assert.equal(fromOriginal.stopped?.reason, 'rescue.limit');
  });
});

async function sealHarbor(dirs: string[]): Promise<{ packetId?: string }> {
  const root = await stageFixture('react-native-basic');
  dirs.push(root);
  const captures = await mkdtemp(path.join(tmpdir(), 'rescue-captures-'));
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
      { captureId: 'detail', locale: 'en-US', headline: 'One item', subhead: 'Checked off' },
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
  const gate = await runPreflight({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
  });
  return runSeal({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
    confirmCopy: true,
    confirmPrivacy: true,
    requiresLogin: true,
    reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
    demoAccount: { username: 'ada', password: 's3cret-password' },
    acknowledgeWarningIds: gate.findings
      .filter((item) => item.severity === 'warning')
      .map((item) => item.id),
  });
}
