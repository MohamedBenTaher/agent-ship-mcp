import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { runDogfood } from '../src/dogfood/run.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('dogfood report', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('reports blockers for a fixture app without contacting a store', async () => {
    const root = await stageFixture('rn-gaps');
    dirs.push(root);
    const report = await runDogfood({ appPath: root });
    assert.equal(report.framework, 'react-native');
    assert.ok(report.findings.some((item) => item.id === 'apple.privacy_policy_url.missing'));
    assert.match(report.markdown, /# AgentShipMCP dogfood report/);
    assert.match(report.markdown, /## Next steps/);
    assert.ok(report.nextSteps.length > 0);
    assert.equal(report.renderedAssets.length, 0);
  });

  it('renders supplied captures and records the slot sizes', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'dogfood-captures-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    const report = await runDogfood({ appPath: root, capturesDir: captures });
    assert.equal(report.framework, 'react-native');
    assert.ok(report.renderedAssets.some((asset) => asset.slot === 'apple.iphone'));
    assert.ok(report.renderedAssets.some((asset) => asset.slot === 'play.feature_graphic'));
    assert.match(report.markdown, /## Rendered assets/);
  });
});
