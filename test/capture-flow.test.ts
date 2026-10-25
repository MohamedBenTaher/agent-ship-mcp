import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { generateCaptureFlow } from '../src/captures/flow.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('capture flow generation', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('writes a Maestro flow from a prompt', () => {
    const root = `${stageFixturePath('react-native-basic')}`;
    dirs.push(root);
    const result = generateCaptureFlow(root, {
      prompt: 'home, then the saved list',
      provider: 'maestro',
      appId: 'com.example.app',
    });
    assert.equal(result.files.length, 1);
    assert.ok(existsSync(result.files[0]!));
    const text = readFileSync(result.files[0]!, 'utf8');
    assert.match(text, /appId: com\.example\.app/);
    assert.match(text, /takeScreenshot: 01-home/);
    assert.match(text, /home, then the saved list/);
    assert.match(result.command, /maestro test/);
  });

  it('writes a Flutter integration test and driver', () => {
    const root = `${stageFixturePath('react-native-basic')}`;
    dirs.push(root);
    const result = generateCaptureFlow(root, {
      prompt: 'home and settings',
      provider: 'flutter',
      applicationId: 'com.example.app',
    });
    assert.equal(result.files.length, 2);
    const driver = result.files.find((file) => file.endsWith('integration_test.dart'));
    assert.ok(driver);
    assert.match(readFileSync(driver!, 'utf8'), /AGENTSHIP_CAPTURE_OUT/);
    assert.match(result.command, /flutter drive/);
  });

  it('writes a Detox test', () => {
    const root = `${stageFixturePath('react-native-basic')}`;
    dirs.push(root);
    const result = generateCaptureFlow(root, { prompt: 'home', provider: 'detox' });
    assert.match(readFileSync(result.files[0]!, 'utf8'), /device\.takeScreenshot\('01-home'\)/);
    assert.match(result.command, /detox test/);
  });

  it('falls back to a single home screen when no prompt or map exists', async () => {
    const root = await stageFixturePath('react-native-basic');
    dirs.push(root);
    const result = generateCaptureFlow(root, { prompt: '  ', provider: 'maestro' });
    const text = readFileSync(result.files[0]!, 'utf8');
    assert.match(text, /takeScreenshot: 01-home/);
    assert.deepEqual(result.screens, ['01-home']);
  });
});

async function stageFixturePath(fixture: string): Promise<string> {
  return stageFixture(fixture);
}
