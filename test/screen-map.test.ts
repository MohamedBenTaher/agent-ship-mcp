import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { generateCaptureFlow } from '../src/captures/flow.js';
import { buildScreenMap, readScreenMap, writeScreenMap } from '../src/screens/map.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('app screen map', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('drafts a map from a prompt and writes json + markdown', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const map = buildScreenMap({
      app: 'Harbor',
      framework: 'react-native',
      prompt: 'home, saved tab; settings',
    });
    assert.equal(map.screens.length, 3);
    assert.deepEqual(
      map.screens.map((screen) => screen.id),
      ['01-home', '02-saved-tab', '03-settings'],
    );
    const paths = writeScreenMap(root, map);
    assert.ok(existsSync(paths.jsonPath));
    assert.ok(existsSync(paths.markdownPath));
    assert.match(readFileSync(paths.markdownPath, 'utf8'), /App screen map/);
    const loaded = readScreenMap(root);
    assert.equal(loaded?.screens.length, 3);
  });

  it('uses the stored map for one screenshot per screen', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    writeScreenMap(
      root,
      buildScreenMap({
        app: 'Harbor',
        framework: 'react-native',
        screens: [
          { name: 'Home', features: ['shared list'] },
          { name: 'Saved', features: ['saved items'] },
        ],
      }),
    );
    const result = generateCaptureFlow(root, { provider: 'maestro', appId: 'com.example.app' });
    const text = readFileSync(result.files[0]!, 'utf8');
    assert.match(text, /takeScreenshot: 01-home/);
    assert.match(text, /takeScreenshot: 02-saved/);
    assert.deepEqual(result.screens, ['01-home', '02-saved']);
  });
});
