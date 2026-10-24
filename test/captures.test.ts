import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { captureFromProject } from '../src/captures/run.js';
import { detectProject } from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, useProjectConfig, writeCapture } from './helpers.js';

describe('capture providers', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('scans a configured directory', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await mkdir(path.join(root, 'shots'));
    await writeCapture(path.join(root, 'shots', 'one.png'), 900, 1600);
    await writeCapture(path.join(root, 'shots', 'two.png'), 900, 1600);
    useProjectConfig(root, {
      captures: { provider: 'directory', directory: 'shots' },
    });
    const detected = await detectProject(root);
    assert.ok(detected.chosen);
    const run = await captureFromProject(detected.chosen);
    assert.equal(run.provider, 'directory');
    assert.equal(run.captures.length, 2);
    assert.ok(run.captures[0]?.sha256);
  });

  it('runs a configured command that writes screenshots into the capture directory', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await writeCapture(path.join(root, 'source.png'), 900, 1600);
    await useProjectConfig(root, {
      captures: {
        provider: 'command',
        command: 'cp source.png "$AGENTSHIP_CAPTURE_OUT/command-shot.png"',
        timeoutMs: 60_000,
      },
    });
    const detected = await detectProject(root);
    assert.ok(detected.chosen);
    const run = await captureFromProject(detected.chosen);
    assert.equal(run.provider, 'command');
    assert.equal(run.captures.length, 1);
    assert.equal(run.findings.filter((item) => item.severity === 'blocker').length, 0);
    assert.ok(run.output && readFileSync(run.captures[0]!.path).length > 0);
  });
});
