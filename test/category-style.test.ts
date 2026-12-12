import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { detectProject, runRenderScreenshots } from '../src/pipeline.js';
import { appCategory, categoryStyle } from '../src/render/category.js';
import { creativeTree } from '../src/render/creative.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('category style and icon silhouette', () => {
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

  it('maps app descriptions to category styles', () => {
    assert.equal(
      appCategory('billy local-first bill splitting for trips and roommates'),
      'finance',
    );
    assert.equal(appCategory('a travel itinerary and hotel booking app'), 'travel');
    assert.equal(appCategory('a task manager and habit tracker'), 'productivity');
    assert.equal(appCategory('a workout and sleep coach'), 'health');
    assert.equal(appCategory('recipes and grocery lists'), 'food');
    assert.equal(appCategory('language lessons for students'), 'education');
    assert.equal(appCategory('a puzzle racing game'), 'games');
    assert.equal(appCategory('a qr scanner utility'), 'utility');

    for (const category of [
      'finance',
      'travel',
      'productivity',
      'health',
      'food',
      'education',
      'games',
      'utility',
    ] as const) {
      const style = categoryStyle(category, {
        source: 'override',
        color: {
          background: '#ecead8',
          surface: '#faf9f0',
          text: '#22221e',
          primary: '#ef6a32',
          secondary: '#5c5b52',
          accent: '#f5c842',
        },
        font: { family: 'Inter', files: [], bundledFallback: true },
        spacing: 8,
        radius: 16,
      });
      assert.match(style.from, /^#[0-9a-f]{6}$/);
      assert.match(style.to, /^#[0-9a-f]{6}$/);
      assert.notEqual(style.from, style.to);
    }
  });

  it('assigns reference layouts per category and stacks productivity creatives', () => {
    const tokens = {
      source: 'override' as const,
      color: {
        background: '#ecead8',
        surface: '#faf9f0',
        text: '#22221e',
        primary: '#ef6a32',
        secondary: '#5c5b52',
        accent: '#f5c842',
      },
      font: { family: 'Inter', files: [], bundledFallback: true },
      spacing: 8,
      radius: 16,
    };
    const expected: Record<string, string> = {
      finance: 'split',
      travel: 'immersive',
      productivity: 'stacked',
      health: 'immersive',
      food: 'split',
      education: 'stacked',
      games: 'immersive',
      utility: 'split',
    };
    for (const [category, layout] of Object.entries(expected)) {
      const style = categoryStyle(category as never, tokens);
      assert.equal(style.layout, layout, category);
      assert.ok(style.formula.length > 0, category);
    }

    const tree = creativeTree({
      tokens,
      category: 'productivity',
      sceneIndex: 0,
      width: 3840,
      height: 2560,
      safe: { x: 836, y: 765, width: 2168, height: 1030 },
      headline: 'Every plan, *in order*',
      subhead: 'Tasks tidy themselves',
      weights: { headline: 700, body: 500 },
    });
    const safeNode = (tree.props.children as Array<Record<string, unknown>>)[1] as {
      props: { style: Record<string, unknown> };
    };
    assert.equal(safeNode.props.style.flexDirection, 'column');

    const splitTree = creativeTree({
      tokens,
      category: 'finance',
      sceneIndex: 0,
      width: 3840,
      height: 2560,
      safe: { x: 836, y: 765, width: 2168, height: 1030 },
      headline: 'Split bills, *not* friendships',
      subhead: 'See who owes what',
      weights: { headline: 700, body: 500 },
    });
    const splitSafe = (splitTree.props.children as Array<Record<string, unknown>>)[1] as {
      props: { style: Record<string, unknown> };
    };
    assert.notEqual(splitSafe.props.style.flexDirection, 'column');
  });

  it('fills opaque App Store icons without a letterbox border', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const image = sharp({
      create: {
        width: 1024,
        height: 1032,
        channels: 4,
        background: { r: 239, g: 106, b: 50, alpha: 1 },
      },
    }).png();
    await image.toFile(path.join(root, 'assets', 'play-icon.png'));
    await sharp({
      create: {
        width: 1024,
        height: 1032,
        channels: 4,
        background: { r: 239, g: 106, b: 50, alpha: 1 },
      },
    })
      .png()
      .toFile(path.join(root, 'assets', 'icon.png'));
    const captures = await mkdtemp(path.join(tmpdir(), 'icon-radius-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await detectProject(root);
    const rendered = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'one', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'one', locale: 'en-US', headline: 'Split *bills*', subhead: 'Shared' },
      ],
    });
    const icon = rendered.assets.find((asset) => asset.slot === 'apple.icon');
    assert.ok(icon);
    assert.equal(icon.width, 1024);
    assert.equal(icon.height, 1024);
    const { data, info } = await sharp(icon.path).raw().toBuffer({ resolveWithObject: true });
    const corner = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    for (const [x, y] of [
      [0, 0],
      [1023, 0],
      [0, 1023],
      [1023, 1023],
    ]) {
      const [r, g, b] = corner(x, y);
      assert.ok(Math.abs((r ?? 0) - 239) <= 3, `corner ${x},${y} red ${r}`);
      assert.ok(Math.abs((g ?? 0) - 106) <= 3, `corner ${x},${y} green ${g}`);
      assert.ok(Math.abs((b ?? 0) - 50) <= 3, `corner ${x},${y} blue ${b}`);
    }
  });
});
