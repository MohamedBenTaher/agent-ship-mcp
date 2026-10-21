import { statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { previewGif } from '../src/launch/kit.js';
import { detectProject, runRenderFeature, runRenderScreenshots } from '../src/pipeline.js';
import { stageFixture, useHome, writeCapture } from '../test/helpers.js';

const home = await useHome();
const root = await stageFixture('react-native-basic');
const captures = await mkdtemp(path.join(tmpdir(), 'bench-captures-'));

try {
  const list = path.join(captures, 'one.png');
  const detail = path.join(captures, 'two.png');
  await writeCapture(list, 900, 1600);
  await writeCapture(detail, 900, 1600);
  const detected = await detectProject(root);
  const project = detected.chosen;
  if (!project) {
    throw new Error('Harbor fixture was not detected');
  }

  const started = performance.now();
  const screenshots = await runRenderScreenshots({
    projectRoot: root,
    stores: ['apple', 'google'],
    captures: [
      { id: 'list', path: list, locale: 'en-US' },
      { id: 'detail', path: detail, locale: 'en-US' },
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
  const renderMs = Math.round(performance.now() - started);

  const files = [
    ...screenshots.assets.map((asset) => ({
      slot: asset.slot,
      locale: asset.locale,
      bytes: assetByteLength(asset.path),
      width: asset.width,
      height: asset.height,
      hasAlpha: asset.hasAlpha,
    })),
  ];
  if (feature.asset) {
    files.push({
      slot: feature.asset.slot,
      locale: feature.asset.locale,
      bytes: assetByteLength(feature.asset.path),
      width: feature.asset.width,
      height: feature.asset.height,
      hasAlpha: feature.asset.hasAlpha,
    });
  }
  const pngBytes = files.reduce((sum, file) => sum + file.bytes, 0);

  const frames = screenshots.assets
    .filter((asset) => asset.slot === 'apple.iphone' || asset.slot === 'play.phone')
    .map((asset) => path.resolve(root, asset.path));
  const gifStarted = performance.now();
  const gif = await previewGif(frames, hex(project.design.color.background));
  const gifMs = Math.round(performance.now() - gifStarted);

  console.log(`render_ms ${renderMs}`);
  console.log(`png_bytes ${pngBytes}`);
  console.log(`png_files ${files.length}`);
  for (const file of files) {
    console.log(
      `png ${file.slot} ${file.locale} ${file.width}x${file.height} alpha=${file.hasAlpha} bytes=${file.bytes}`,
    );
  }
  if (gif.kind === 'gif') {
    console.log(
      `gif_ms ${gifMs} gif_bytes ${gif.bytes.length} ${gif.width}x${gif.height} frames=${gif.frames}`,
    );
  } else {
    console.log(`gif_ms ${gifMs} gif_omitted ${gif.reason}`);
  }
} finally {
  await rm(home, { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
  await rm(captures, { recursive: true, force: true });
}

function assetByteLength(file: string): number {
  return statSync(file).size;
}

function hex(value: string): { r: number; g: number; b: number } {
  const normalized = value.startsWith('#') ? value.slice(1) : value;
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}
