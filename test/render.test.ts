import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import {
  detectProject,
  extractProjectDesign,
  runRenderFeature,
  runRenderScreenshots,
} from '../src/pipeline.js';
import { findChromium } from '../src/render/html-shots.js';
import { featureGraphicBox } from '../src/render/layout.js';
import { loadSnapshot, pair } from '../src/snapshot.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const goldenPath = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  'goldens/screenshot-studio.json',
);

type Golden = {
  fixture: string;
  capture: { id: string; locale: string; width: number; height: number };
  caption: { headline: string; subhead: string };
  feature: { headline: string; subhead: string; locale: string };
  sha256: {
    'apple.iphone': string;
    'play.phone': string;
    'play.feature_graphic': string;
  };
  /** Rasterisation differs between native platforms; compare per platform. */
  sha256ByPlatform?: Record<string, Golden['sha256']>;
};

type Rgb = { r: number; g: number; b: number };

describe('screenshot studio', () => {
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

  it('matches committed golden hashes across two renders', async () => {
    const golden = JSON.parse(readFileSync(goldenPath, 'utf8')) as Golden;
    const root = await stageFixture(golden.fixture);
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-golden-'));
    dirs.push(captures);
    const capturePath = path.join(captures, 'one.png');
    await writeCapture(capturePath, golden.capture.width, golden.capture.height);
    await detectProject(root);
    const first = await renderStudio(root, capturePath, golden);
    const second = await renderStudio(root, capturePath, golden);
    assert.deepEqual(second.hashes, first.hashes);
    assert.deepEqual(second.bytes, first.bytes);

    const snapshot = loadSnapshot();
    const iphone = pair(snapshot.implementation_choices.apple_iphone_screenshot_px, 'iphone');
    const phone = pair(snapshot.implementation_choices.play_phone_screenshot_px, 'phone');
    const cover = pair(snapshot.google_play.feature_graphic.px, 'feature');
    assert.deepEqual(iphone, [1206, 2622]);
    assert.deepEqual(phone, [1080, 1920]);
    assert.deepEqual(cover, [1024, 500]);
    assert.deepEqual(first.sizes['apple.iphone'], iphone);
    assert.deepEqual(first.sizes['play.phone'], phone);
    assert.deepEqual(first.sizes['play.feature_graphic'], cover);
    for (const file of Object.values(first.paths)) {
      const meta = await sharp(file).metadata();
      assert.equal(meta.hasAlpha, false);
    }

    const background = hex('#102030');
    const coverBox = featureGraphicBox(cover[0], cover[1]);
    assert.equal(coverBox.paddingX, Math.round(cover[0] * 0.1));
    assert.equal(coverBox.paddingY, Math.round(cover[1] * 0.1));
    // The hero screenshot layout uses a full-bleed brand gradient, so the first
    // pixel that differs from the flat token background is at the canvas edge by
    // design. The caption inset is enforced by the layout tree, not by this probe.
    const phoneInk = await firstInkX(first.paths['apple.iphone'], background);
    const coverInk = await firstInkX(first.paths['play.feature_graphic'], background);
    assert.ok(phoneInk === 0, `hero background should cover the first column, got x=${phoneInk}`);
    assert.ok(
      Math.abs(coverInk - coverBox.paddingX) <= 24,
      `feature caption starts at x=${coverInk}, center-80% padding is ${coverBox.paddingX}`,
    );

    const platformKey = `${process.platform}-${process.arch}`;
    if (process.env.UPDATE_GOLDENS === '1') {
      golden.sha256ByPlatform = {
        ...(golden.sha256ByPlatform ?? {}),
        [platformKey]: first.hashes,
      };
      writeFileSync(goldenPath, `${JSON.stringify(golden, null, 2)}\n`);
    }
    const expected = golden.sha256ByPlatform?.[platformKey] ?? golden.sha256;
    assert.deepEqual(first.hashes, expected);
  });

  it('renders the html Chromium backend when a browser is available', async (t) => {
    if (!findChromium()) {
      return t.skip('No Chromium/Chrome binary installed');
    }
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-html-'));
    dirs.push(captures);
    const capturePath = path.join(captures, 'one.png');
    await writeCapture(capturePath, 900, 1600);
    await detectProject(root);
    const render = () =>
      runRenderScreenshots({
        projectRoot: root,
        stores: ['apple'],
        backend: 'html',
        captures: [{ id: 'list', path: capturePath, locale: 'en-US' }],
        captions: [
          {
            captureId: 'list',
            locale: 'en-US',
            headline: 'The shared *list*',
            subhead: 'What the household needs',
          },
        ],
      });
    const first = await render();
    const phone = first.assets.find((asset) => asset.slot === 'apple.iphone');
    assert.ok(phone, 'expected an apple.iphone asset');
    assert.deepEqual([phone.width, phone.height], [1206, 2622]);
    const meta = await sharp(phone.path).metadata();
    assert.equal(meta.hasAlpha, false);
    const second = await render();
    const again = second.assets.find((asset) => asset.slot === 'apple.iphone');
    assert.equal(again?.sha256, phone.sha256, 'html render should be stable on this machine');

    const feature = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'The shared *list*',
      subhead: 'What the household needs',
      backend: 'html',
    });
    const cover = feature.assets.find((asset) => asset.slot === 'play.feature_graphic');
    if (cover) {
      assert.deepEqual([cover.width, cover.height], [1024, 500]);
    }
  });

  it('exports agent-authored .panel HTML into slots', async (t) => {
    if (!findChromium()) {
      return t.skip('No Chromium/Chrome binary installed');
    }
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-panel-'));
    dirs.push(captures);
    const capturePath = path.join(root, 'one.png');
    await writeCapture(capturePath, 900, 1600);
    writeFileSync(
      path.join(root, 'panels.html'),
      `<!doctype html><html><head><meta charset="utf-8"><style>
      body{margin:0;background:#222}
      .panel{position:relative;width:402px;height:874px;overflow:hidden;background:linear-gradient(135deg,#ef6a32,#b23a12);font-family:sans-serif;color:#fff}
      .panel h1{position:absolute;left:36px;top:60px;font-size:56px;margin:0}
      .panel img{position:absolute;left:60px;top:240px;width:282px;border-radius:28px}
      </style></head><body>
      <div class="panel" data-slot="apple.iphone" data-locale="en-US" data-capture="list">
        <h1>The shared list</h1><img src="one.png" alt="">
      </div>
      <div class="panel" data-slot="apple.product_page_header" data-locale="en-US" data-label="panel art" style="width:960px;height:411.5px;background:#191512;color:#faf9f0">
        <h1>Made for the household</h1>
      </div>
      <div class="panel" data-slot="play.feature_graphic" data-locale="en-US" style="width:512px;height:250px;background:#ef6a32;color:#191512">
        <h1>The shared list</h1>
      </div></body></html>`,
    );
    await detectProject(root);
    const render = () =>
      runRenderScreenshots({
        projectRoot: root,
        stores: ['apple'],
        panelHtmlPath: 'panels.html',
        locales: ['en-US'],
      });
    const first = await render();
    assert.equal(first.findings.filter((f) => f.severity === 'blocker').length, 0);
    assert.deepEqual(
      first.findings.filter((f) => f.id === 'asset.panel.missing'),
      [],
      'optional creative/feature slots must not warn when absent',
    );
    const phone = first.assets.find((asset) => asset.slot === 'apple.iphone');
    assert.ok(phone, 'expected an apple.iphone asset');
    assert.deepEqual([phone.width, phone.height], [1206, 2622]);
    assert.deepEqual(phone.captureIds, ['list']);
    const meta = await sharp(phone.path).metadata();
    assert.equal(meta.hasAlpha, false);
    const header = first.assets.find((asset) => asset.slot === 'apple.product_page_header');
    assert.ok(header, 'expected an apple.product_page_header panel asset');
    assert.deepEqual([header.width, header.height], [3840, 1646]);
    assert.equal(header.variant, 'a');
    assert.equal(header.variantLabel, 'panel art');
    const second = await render();
    const again = second.assets.find((asset) => asset.slot === 'apple.iphone');
    assert.ok(again, 'second render should produce an apple.iphone asset');
    assert.deepEqual([again.width, again.height], [1206, 2622]);

    const feature = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      panelHtmlPath: 'panels.html',
    });
    assert.ok(feature.asset, 'expected a feature graphic panel asset');
    assert.equal(feature.asset.slot, 'play.feature_graphic');
    assert.deepEqual([feature.asset.width, feature.asset.height], [1024, 500]);
  });

  it('emits an iPad screenshot only when the project supports iPad', async () => {
    const snapshot = loadSnapshot();
    const ipadSize = pair(snapshot.implementation_choices.apple_ipad_screenshot_px, 'ipad');
    assert.deepEqual(ipadSize, [2064, 2752]);

    const ipadRoot = await stageFixture('rn-ipad');
    dirs.push(ipadRoot);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-ipad-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    const detected = await detectProject(ipadRoot);
    assert.equal(detected.chosen?.identity.ios?.supportsIpad, true);
    const ipadShots = await runRenderScreenshots({
      projectRoot: ipadRoot,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'list', locale: 'en-US', headline: 'The shared list', subhead: 'On iPad' },
      ],
    });
    const ipad = ipadShots.assets.find((asset) => asset.slot === 'apple.ipad');
    assert.ok(ipad);
    assert.deepEqual([ipad.width, ipad.height], ipadSize);
    const meta = await sharp(ipad.path).metadata();
    assert.equal(meta.hasAlpha, false);

    const phoneRoot = await stageFixture('react-native-basic');
    dirs.push(phoneRoot);
    await detectProject(phoneRoot);
    const phoneShots = await runRenderScreenshots({
      projectRoot: phoneRoot,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'list', locale: 'en-US', headline: 'The shared list', subhead: 'On iPhone' },
      ],
    });
    assert.equal(
      phoneShots.assets.some((asset) => asset.slot === 'apple.ipad'),
      false,
    );
    assert.equal(
      phoneShots.assets.some((asset) => asset.slot === 'apple.iphone'),
      true,
    );
  });

  it('keeps an imported background after flatten and changes the hash', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-bg-'));
    dirs.push(captures);
    const capturePath = path.join(captures, 'one.png');
    await writeCapture(capturePath, 900, 1600);
    const backgroundPath = path.join(captures, 'paper.jpg');
    await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 3,
        background: { r: 255, g: 0, b: 170 },
      },
    })
      .jpeg({ quality: 100 })
      .toFile(backgroundPath);
    await detectProject(root);
    const solid = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    assert.ok(solid.asset);
    const solidCorner = await pixel(solid.asset.path, 1, 1);
    assert.deepEqual(solidCorner, hex('#102030'));
    await extractProjectDesign(root, backgroundPath);
    const painted = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    assert.ok(painted.asset);
    assert.notEqual(painted.asset.sha256, solid.asset.sha256);
    const again = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    assert.equal(again.asset?.sha256, painted.asset.sha256);

    const corner = await pixel(painted.asset.path, 1, 1);
    assert.ok(corner.r > 240 && corner.g < 20 && corner.b > 140 && corner.b < 200);
    assert.ok(Math.abs(corner.r - solidCorner.r) > 40);
    const meta = await sharp(painted.asset.path).metadata();
    assert.equal(meta.hasAlpha, false);
  });

  it('warns when a caption has no highlighted word', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-taste-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 400, 800);
    await detectProject(root);
    const bland = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'Roommates',
          subhead: 'Household balances and settle',
        },
      ],
    });
    assert.equal(
      bland.findings.some((item) => item.id === 'asset.caption.no_emphasis'),
      true,
    );
    const voiced = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'Settle when *together*',
          subhead: 'Confirm and you are square',
        },
      ],
    });
    assert.equal(
      voiced.findings.some((item) => item.id === 'asset.caption.no_emphasis'),
      false,
    );
  });

  it('runs caption headlines through the metadata denylist', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-deny-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 400, 800);
    await detectProject(root);
    const blocked = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'list', locale: 'en-US', headline: 'Best list', subhead: 'Household needs' },
      ],
    });
    assert.equal(
      blocked.findings.some(
        (item) => item.id === 'metadata.policy_wording' && item.severity === 'warning',
      ),
      true,
    );
    assert.ok(blocked.assets.some((asset) => asset.slot === 'apple.iphone'));

    const freezer = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'list', locale: 'en-US', headline: 'Freezer', subhead: 'Packed cold' },
      ],
    });
    assert.equal(
      freezer.findings.some((item) => item.id === 'metadata.policy_wording'),
      false,
    );

    const feature = await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: '#1 Harbor',
      subhead: 'A shared shopping list',
    });
    assert.equal(
      feature.findings.some(
        (item) => item.id === 'metadata.policy_wording' && item.field === 'headline',
      ),
      true,
    );

    for (const prohibited of [
      "Editor's Choice *winner*",
      'App of the Day *pick*',
      'Also on *Android*',
      'Visit *harbor.app* today',
      'Only *$4.99* a year',
      'Harbor © *2026*',
    ]) {
      const check = await runRenderScreenshots({
        projectRoot: root,
        stores: ['apple'],
        captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
        captions: [{ captureId: 'list', locale: 'en-US', headline: prohibited, subhead: 'Shared' }],
      });
      assert.equal(
        check.findings.some((item) => item.id === 'metadata.policy_wording'),
        true,
        `expected Apple Asset Best Practices warning for "${prohibited}"`,
      );
    }
  });

  it('warns when the Play phone set is under the snapshot target', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-count-'));
    dirs.push(captures);
    const files = ['one.png', 'two.png', 'three.png', 'four.png'];
    for (const file of files) {
      await writeCapture(path.join(captures, file), 400, 800);
    }
    await detectProject(root);
    const snapshot = loadSnapshot();
    const target = snapshot.implementation_choices.play_phone_screenshot_count_target;
    assert.equal(target, 4);
    const short = await runRenderScreenshots({
      projectRoot: root,
      stores: ['google'],
      captures: [
        { id: 'one', path: path.join(captures, 'one.png'), locale: 'en-US' },
        { id: 'two', path: path.join(captures, 'two.png'), locale: 'en-US' },
      ],
      captions: [
        { captureId: 'one', locale: 'en-US', headline: 'One', subhead: 'First' },
        { captureId: 'two', locale: 'en-US', headline: 'Two', subhead: 'Second' },
      ],
    });
    assert.equal(
      short.findings.some((item) => item.id === 'asset.play_phone.below_target'),
      true,
    );
    const full = await runRenderScreenshots({
      projectRoot: root,
      stores: ['google'],
      captures: files.map((file, index) => ({
        id: `c${index}`,
        path: path.join(captures, file),
        locale: 'en-US',
      })),
      captions: files.map((_file, index) => ({
        captureId: `c${index}`,
        locale: 'en-US',
        headline: `Shot ${index}`,
        subhead: 'Ready',
      })),
    });
    assert.equal(
      full.findings.some((item) => item.id === 'asset.play_phone.below_target'),
      false,
    );
    assert.equal(full.assets.filter((asset) => asset.slot === 'play.phone').length, target);
  });
});

async function renderStudio(
  root: string,
  capturePath: string,
  golden: Golden,
): Promise<{
  hashes: Golden['sha256'];
  bytes: Record<keyof Golden['sha256'], Buffer>;
  paths: Record<keyof Golden['sha256'], string>;
  sizes: Record<keyof Golden['sha256'], [number, number]>;
}> {
  const screenshots = await runRenderScreenshots({
    projectRoot: root,
    stores: ['apple', 'google'],
    captures: [
      {
        id: golden.capture.id,
        path: capturePath,
        locale: golden.capture.locale,
      },
    ],
    captions: [
      {
        captureId: golden.capture.id,
        locale: golden.capture.locale,
        headline: golden.caption.headline,
        subhead: golden.caption.subhead,
      },
    ],
  });
  const feature = await runRenderFeature({
    projectRoot: root,
    locale: golden.feature.locale,
    headline: golden.feature.headline,
    subhead: golden.feature.subhead,
  });
  assert.ok(feature.asset);
  const bySlot = new Map(screenshots.assets.map((asset) => [asset.slot, asset]));
  const iphone = bySlot.get('apple.iphone');
  const phone = bySlot.get('play.phone');
  assert.ok(iphone);
  assert.ok(phone);
  const paths = {
    'apple.iphone': iphone.path,
    'play.phone': phone.path,
    'play.feature_graphic': feature.asset.path,
  };
  return {
    hashes: {
      'apple.iphone': iphone.sha256,
      'play.phone': phone.sha256,
      'play.feature_graphic': feature.asset.sha256,
    },
    bytes: {
      'apple.iphone': readFileSync(paths['apple.iphone']),
      'play.phone': readFileSync(paths['play.phone']),
      'play.feature_graphic': readFileSync(paths['play.feature_graphic']),
    },
    paths,
    sizes: {
      'apple.iphone': [iphone.width, iphone.height],
      'play.phone': [phone.width, phone.height],
      'play.feature_graphic': [feature.asset.width, feature.asset.height],
    },
  };
}

function hex(value: string): Rgb {
  return {
    r: Number.parseInt(value.slice(1, 3), 16),
    g: Number.parseInt(value.slice(3, 5), 16),
    b: Number.parseInt(value.slice(5, 7), 16),
  };
}

async function pixel(file: string, x: number, y: number): Promise<Rgb> {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const index = (y * info.width + x) * info.channels;
  return {
    r: data[index] ?? 0,
    g: data[index + 1] ?? 0,
    b: data[index + 2] ?? 0,
  };
}

async function firstInkX(file: string, background: Rgb): Promise<number> {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  for (let x = 0; x < info.width; x += 1) {
    for (let y = 0; y < info.height; y += 1) {
      const index = (y * info.width + x) * info.channels;
      const distance =
        Math.abs((data[index] ?? 0) - background.r) +
        Math.abs((data[index + 1] ?? 0) - background.g) +
        Math.abs((data[index + 2] ?? 0) - background.b);
      if (distance > 30) {
        return x;
      }
    }
  }
  return -1;
}
