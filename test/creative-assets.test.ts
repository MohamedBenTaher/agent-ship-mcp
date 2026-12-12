import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import {
  detectProject,
  runBuildMetadata,
  runPreflight,
  runRecordCreativePick,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { appCategory, categoryStyle } from '../src/render/category.js';
import { loadSnapshot, pair } from '../src/snapshot.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('Apple creative assets', () => {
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

  it('renders header and search-result images inside Apple safe areas', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'creatives-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    const detected = await detectProject(root);
    assert.ok(detected.chosen);

    const rendered = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'one', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'one',
          locale: 'en-US',
          headline: 'Split bills, *not* friendships',
          subhead: 'See who owes what',
        },
      ],
    });

    const snapshot = loadSnapshot();
    const header = rendered.assets.find((asset) => asset.slot === 'apple.product_page_header');
    const search = rendered.assets.find((asset) => asset.slot === 'apple.search_results');
    assert.ok(header);
    assert.ok(search);
    assert.deepEqual(
      [header.width, header.height],
      pair(snapshot.implementation_choices.apple_product_page_header_px, 'header'),
    );
    assert.deepEqual(
      [search.width, search.height],
      pair(snapshot.implementation_choices.apple_search_results_px, 'search'),
    );
    assert.equal(header.hasAlpha, false);
    assert.equal(search.hasAlpha, false);
    assert.deepEqual(header.captureIds, ['one']);
    assert.deepEqual(search.captureIds, ['one']);
    const headerB = rendered.assets.find(
      (asset) => asset.slot === 'apple.product_page_header' && asset.variant === 'b',
    );
    const searchB = rendered.assets.find(
      (asset) => asset.slot === 'apple.search_results' && asset.variant === 'b',
    );
    assert.ok(headerB);
    assert.ok(searchB);
    assert.equal(header.variant, 'a');
    assert.notEqual(headerB.sha256, header.sha256);
    assert.ok(headerB.variantLabel);
    assert.ok(searchB.variantLabel);

    const specs = snapshot.apple.screenshots.creative_assets;
    const cases = [
      { asset: header, safe: specs.product_page_header.safe_area },
      { asset: search, safe: specs.search_results.safe_area },
    ] as const;
    const background = categoryStyle(
      appCategory(detected.chosen.identity.displayName),
      detected.chosen.design,
    ).from;
    for (const item of cases) {
      const { data, info } = await sharp(item.asset.path).raw().toBuffer({
        resolveWithObject: true,
      });
      const channels = info.channels;
      const at = (x: number, y: number) => {
        const i = (y * info.width + x) * channels;
        return [data[i], data[i + 1], data[i + 2]];
      };
      const expected = [
        Number.parseInt(background.slice(1, 3), 16),
        Number.parseInt(background.slice(3, 5), 16),
        Number.parseInt(background.slice(5, 7), 16),
      ];
      const actual = at(5, 5);
      for (let channel = 0; channel < 3; channel += 1) {
        assert.ok(
          Math.abs((actual[channel] ?? 0) - (expected[channel] ?? 0)) <= 3,
          `${item.asset.slot} gradient corner channel ${channel}: ${actual[channel]} vs ${expected[channel]}`,
        );
      }

      const safeData = await sharp(item.asset.path)
        .extract({
          left: item.safe.x,
          top: item.safe.y,
          width: item.safe.width,
          height: item.safe.height,
        })
        .raw()
        .toBuffer();
      const colors = new Set<number>();
      for (let i = 0; i < safeData.length; i += channels) {
        colors.add(
          ((safeData[i] ?? 0) << 16) | ((safeData[i + 1] ?? 0) << 8) | (safeData[i + 2] ?? 0),
        );
        if (colors.size > 20) {
          break;
        }
      }
      assert.ok(colors.size > 20, `${item.asset.slot} safe area is empty`);
    }
  });
});

describe('creative variant picks', () => {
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

  it('records a pick and seals it into creativePicks', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-pick-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await detectProject(root);
    await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'one', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'one',
          locale: 'en-US',
          headline: 'Split bills, *not* friendships',
          subhead: 'See who owes what',
        },
      ],
    });
    const pick = await runRecordCreativePick({
      projectRoot: root,
      slot: 'apple.product_page_header',
      locale: 'en-US',
      variant: 'b',
    });
    assert.equal(pick.picks['apple.product_page_header:en-US'], 'b');
    await assert.rejects(
      runRecordCreativePick({
        projectRoot: root,
        slot: 'apple.search_results',
        locale: 'fr-FR',
        variant: 'b',
      }),
      /No variant b/,
    );

    await runBuildMetadata({ projectRoot: root, locales: ['en-US'], stores: ['apple'] });
    const gate = await runPreflight({ projectRoot: root, stores: ['apple'], locales: ['en-US'] });
    const sealed = await runSeal({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: gate.findings
        .filter((item) => item.severity === 'warning')
        .map((item) => item.id),
    });
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.equal(sealed.manifest?.creativePicks?.['apple.product_page_header:en-US'], 'b');
    assert.equal(sealed.manifest?.creativePicks?.['apple.search_results:en-US'], 'a');
    const variants = sealed.manifest?.assets
      .filter((asset) => asset.slot === 'apple.product_page_header')
      .map((asset) => asset.variant)
      .sort();
    assert.deepEqual(variants, ['a', 'b']);
  });
});
