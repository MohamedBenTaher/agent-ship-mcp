import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { captureFromProject } from '../src/captures/run.js';
import { inferLocaleFromPath } from '../src/locales.js';
import {
  detectProject,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
} from '../src/pipeline.js';
import { fitHeadlineSize, storyGeometry } from '../src/render/story.js';
import { cleanup, stageFixture, useHome, useProjectConfig, writeCapture } from './helpers.js';

describe('multilingual resources', () => {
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

  it('infers capture locales from paths', () => {
    const known = ['en-US', 'fr-FR'];
    assert.equal(inferLocaleFromPath('/shots/en-US/home.png', known), 'en-US');
    assert.equal(inferLocaleFromPath('/shots/fr-FR/home.png', known), 'fr-FR');
    assert.equal(inferLocaleFromPath('/shots/home.de-DE.png', known), 'de-DE');
    assert.equal(inferLocaleFromPath('/shots/home_fr.png', known), 'fr-FR');
    assert.equal(inferLocaleFromPath('/shots/home.png', known), undefined);
    assert.equal(inferLocaleFromPath('/shots/sign-in.png', known), undefined);
  });

  it('scans per-locale capture directories with unique ids', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    for (const dir of ['en-US', 'fr-FR']) {
      await mkdir(path.join(root, 'shots', dir), { recursive: true });
      await writeCapture(path.join(root, 'shots', dir, 'home.png'), 900, 1600);
    }
    await writeCapture(path.join(root, 'shots', 'home.de-DE.png'), 900, 1600);
    useProjectConfig(root, {
      locales: ['en-US', 'fr-FR', 'de-DE'],
      captures: { provider: 'directory', directory: 'shots' },
    });
    const detected = await detectProject(root);
    assert.ok(detected.chosen);
    const run = await captureFromProject(detected.chosen);
    assert.deepEqual(run.captures.map((item) => item.locale).sort(), ['de-DE', 'en-US', 'fr-FR']);
    assert.equal(new Set(run.captures.map((item) => item.id)).size, 3);
  });

  it('expands translated captions across locales and skips uncovered ones', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-multi-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await detectProject(root);
    const rendered = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US', 'fr-FR', 'es-ES'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'Split *bills* fairly',
          subhead: 'See who owes what',
        },
        {
          captureId: 'list',
          locale: 'fr-FR',
          headline: 'Partagez *juste*',
          subhead: 'Qui doit quoi',
        },
      ],
    });
    const locales = new Set(
      rendered.assets.filter((asset) => asset.slot === 'apple.iphone').map((asset) => asset.locale),
    );
    assert.deepEqual([...locales].sort(), ['en-US', 'fr-FR']);
    assert.ok(
      rendered.findings.some(
        (item) => item.id === 'asset.locale.skipped' && item.field === 'es-ES',
      ),
    );
    assert.ok(
      rendered.assets.some(
        (asset) => asset.slot === 'apple.product_page_header' && asset.locale === 'fr-FR',
      ),
    );
  });

  it('renders a feature graphic per locale', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const rendered = await runRenderFeature({
      projectRoot: root,
      captions: [
        { locale: 'en-US', headline: 'Split bills', subhead: 'Local-first' },
        { locale: 'fr-FR', headline: 'Partagez vos', subhead: 'Sans nuage' },
      ],
    });
    assert.equal(rendered.assets.length, 2);
    assert.deepEqual(rendered.assets.map((asset) => asset.locale).sort(), ['en-US', 'fr-FR']);
  });

  it('warns when a covered locale has no screenshots', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-cover-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await detectProject(root);
    await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'Split *bills* fairly',
          subhead: 'See who owes what',
        },
      ],
    });
    const gate = await runPreflight({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US', 'fr-FR'],
    });
    assert.ok(
      gate.findings.some(
        (item) =>
          item.id === 'asset.locale.missing' &&
          item.field === 'fr-FR' &&
          item.severity === 'warning',
      ),
    );
  });

  it('fits tall devices inside the canvas and shrinks long headlines', () => {
    const geometry = storyGeometry(1206, 2622, 900, 1600);
    assert.ok(
      geometry.deviceTop + geometry.bezel * 2 + geometry.screenHeight <= 2622,
      'device must not be clipped',
    );
    const fitted = fitHeadlineSize('Kosten gerecht aufteilen und Freunde bezahlen', 100, 800);
    assert.ok(fitted < 100, `long headline should shrink, got ${fitted}`);
    assert.equal(fitHeadlineSize('Split bills', 100, 800), 100);
  });
});
