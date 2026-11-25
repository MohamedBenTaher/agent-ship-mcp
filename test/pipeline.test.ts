import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import {
  detectProject,
  runBuildMetadata,
  runMonitor,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runRescue,
  runSeal,
  runSubmit,
} from '../src/pipeline.js';
import { loadSnapshot, pair } from '../src/snapshot.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('packet pipeline', () => {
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

  it('renders snapshot sizes and writes a per-store packet', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    await detectProject(root);
    const screenshots = await runRenderScreenshots({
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
    const feature = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    const snapshot = loadSnapshot();
    const iphone = pair(snapshot.implementation_choices.apple_iphone_screenshot_px, 'iphone');
    const phone = pair(snapshot.implementation_choices.play_phone_screenshot_px, 'phone');
    const cover = pair(snapshot.google_play.feature_graphic.px, 'feature');
    for (const asset of screenshots.assets.filter((item) => item.slot === 'apple.iphone')) {
      const meta = await sharp(asset.path).metadata();
      assert.deepEqual([meta.width, meta.height], iphone);
      assert.equal(meta.hasAlpha, false);
    }
    for (const asset of screenshots.assets.filter((item) => item.slot === 'play.phone')) {
      const meta = await sharp(asset.path).metadata();
      assert.deepEqual([meta.width, meta.height], phone);
      assert.equal(meta.hasAlpha, false);
    }
    assert.ok(feature.asset);
    const featureMeta = await sharp(feature.asset.path).metadata();
    assert.deepEqual([featureMeta.width, featureMeta.height], cover);
    assert.equal(featureMeta.hasAlpha, false);

    const drafts = await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
    assert.equal(drafts.drafts.find((draft) => draft.store === 'apple')?.fields.name, 'Harbor');
    assert.equal(drafts.drafts.find((draft) => draft.store === 'google')?.fields.title, 'Harbor');
    assert.ok(
      (drafts.drafts.find((draft) => draft.store === 'apple')?.fields.keywords.length ?? 0) > 0,
    );

    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: [
        'design.tokens.inferred',
        'apple.icon.unverified_spec',
        'apple.screenshot_class.conflict',
        'privacy.permission.undeclared',
      ],
    });
    assert.ok(sealed.packetId);
    assert.equal(sealed.manifest?.submittable, true);
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.equal(
      sealed.findings.some((item) => item.id === 'privacy.map.incomplete'),
      false,
    );
    const manifestText = readFileSync(path.join(sealed.dir ?? '', 'manifest.json'), 'utf8');
    assert.equal(manifestText.includes('do-not-store'), false);
    assert.equal(manifestText.includes(root), false);
    const sheet = readFileSync(path.join(sealed.dir ?? '', 'copy-sheet.md'), 'utf8');
    assert.match(sheet, /## apple \(en-US\)/);
    assert.match(sheet, /## google \(en-US\)/);

    const again = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: [
        'design.tokens.inferred',
        'apple.icon.unverified_spec',
        'apple.screenshot_class.conflict',
        'privacy.permission.undeclared',
      ],
    });
    assert.equal(again.packetId, sealed.packetId);

    const submitted = await runSubmit({
      packetId: sealed.packetId,
      stores: ['apple', 'google'],
      dryRun: true,
      confirmSubmit: false,
      release: 'manual',
    });
    assert.equal(submitted.results[0]?.status, 'sealed');
    assert.deepEqual(submitted.results[0]?.executed, []);
    assert.equal(submitted.results[0]?.dryRun, true);
    assert.equal(submitted.results[0]?.credentials, 'missing');
    assert.equal(JSON.stringify(submitted).includes('READY_FOR_SALE'), false);

    process.env.AGENTSHIP_MOCK_STATES = 'WAITING_FOR_REVIEW,IN_REVIEW,READY_FOR_SALE';
    const first = await runMonitor(sealed.packetId);
    const second = await runMonitor(sealed.packetId);
    assert.equal(first.states.find((state) => state.store === 'apple')?.internal, 'submitted');
    assert.equal(second.states.find((state) => state.store === 'apple')?.internal, 'in_review');
    assert.equal(first.states.find((state) => state.store === 'google')?.internal, 'unknown');

    const rescued = await runRescue({
      packetId: sealed.packetId,
      store: 'apple',
      rawText: 'METADATA_REJECTED Please shorten the description.',
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.ok(rescued.packetId);
    assert.notEqual(rescued.packetId, sealed.packetId);
    const binary = await runRescue({
      packetId: sealed.packetId,
      store: 'apple',
      rawText: 'INVALID_BINARY',
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.equal(binary.packetId, undefined);
    assert.ok(binary.stopped);
  });

  it('renders a Flutter app into a per-store packet', async () => {
    const root = await stageFixture('flutter-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-flutter-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 800, 1400);
    await writeCapture(path.join(captures, 'two.png'), 800, 1400);
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.framework, 'flutter');
    assert.equal(detected.chosen?.design.color.primary, '#6750A4');

    const screenshots = await runRenderScreenshots({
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
          subhead: 'Household needs',
        },
        { captureId: 'detail', locale: 'en-US', headline: 'One item', subhead: 'Checked off' },
      ],
    });
    const feature = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    const snapshot = loadSnapshot();
    const iphone = pair(snapshot.implementation_choices.apple_iphone_screenshot_px, 'iphone');
    const phone = pair(snapshot.implementation_choices.play_phone_screenshot_px, 'phone');
    const icon = pair(snapshot.google_play.icon.px, 'icon');
    const cover = pair(snapshot.google_play.feature_graphic.px, 'feature');
    const expectedBySlot: Record<string, [number, number]> = {
      'apple.iphone': iphone,
      'apple.icon': pair(snapshot.implementation_choices.apple_app_store_icon_px, 'app icon'),
      'apple.product_page_header': pair(
        snapshot.implementation_choices.apple_product_page_header_px,
        'header',
      ),
      'apple.search_results': pair(
        snapshot.implementation_choices.apple_search_results_px,
        'search',
      ),
      'play.phone': phone,
      'play.tablet7': pair(snapshot.implementation_choices.play_tablet7_screenshot_px, 'tablet7'),
      'play.tablet10': pair(
        snapshot.implementation_choices.play_tablet10_screenshot_px,
        'tablet10',
      ),
      'play.icon': icon,
    };
    for (const asset of screenshots.assets) {
      const meta = await sharp(asset.path).metadata();
      assert.deepEqual([meta.width, meta.height], expectedBySlot[asset.slot]);
      if (asset.slot !== 'play.icon') {
        assert.equal(meta.hasAlpha, false);
      }
    }
    const slots = new Set(screenshots.assets.map((asset) => asset.slot));
    for (const slot of [
      'apple.iphone',
      'play.phone',
      'play.tablet7',
      'play.tablet10',
      'play.icon',
    ]) {
      assert.ok(slots.has(slot as never), `missing ${slot}`);
    }
    assert.ok(feature.asset);
    const featureMeta = await sharp(feature.asset.path).metadata();
    assert.deepEqual([featureMeta.width, featureMeta.height], cover);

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
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: gate.findings
        .filter((item) => item.severity === 'warning')
        .map((item) => item.id),
    });
    assert.ok(sealed.packetId);
    assert.equal(sealed.manifest?.submittable, true);
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.deepEqual(sealed.manifest?.stores, ['apple', 'google']);
    assert.equal(
      sealed.findings.some((item) => item.id === 'privacy.map.incomplete'),
      false,
    );
    const manifestText = readFileSync(path.join(sealed.dir ?? '', 'manifest.json'), 'utf8');
    assert.equal(manifestText.includes(root), false);
  });
});
