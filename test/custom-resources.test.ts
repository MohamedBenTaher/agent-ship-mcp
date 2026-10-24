import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { sha256 } from '../src/domain.js';
import {
  detectProject,
  runBuildMetadata,
  runMapDifferences,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, useProjectConfig, writeCapture } from './helpers.js';

describe('custom resources at seal time', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('replaces a rendered slot with a polished asset and applies metadata overrides', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await writeCapture(path.join(root, 'custom-iphone.png'), 1206, 2622);
    useProjectConfig(root, {
      customAssets: [{ slot: 'apple.iphone', locale: 'en-US', path: 'custom-iphone.png' }],
      metadataOverrides: {
        apple: { 'en-US': { description: 'Polished description from agentship.project.json.' } },
      },
    });
    const captures = await mkdtemp(path.join(tmpdir(), 'agentship-custom-'));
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
        { captureId: 'list', locale: 'en-US', headline: 'The list', subhead: 'Shared' },
        { captureId: 'detail', locale: 'en-US', headline: 'One item', subhead: 'Checked' },
      ],
    });
    await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared list',
    });
    await runBuildMetadata({ projectRoot: root, locales: ['en-US'], stores: ['apple', 'google'] });
    await runMapDifferences({ practices: [], projectRoot: root });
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
    assert.ok(sealed.packetId, JSON.stringify(sealed.findings));
    assert.ok(sealed.manifest);
    const customSha = sha256(readFileSync(path.join(root, 'custom-iphone.png')));
    const customAssets = sealed.manifest.assets.filter((asset) => asset.slot === 'apple.iphone');
    assert.ok(customAssets.length >= 1);
    for (const asset of customAssets) {
      assert.equal(asset.sha256, customSha);
    }
    assert.match(
      JSON.stringify(sealed.manifest.metadata),
      /Polished description from agentship\.project\.json\./,
    );
  });
});
