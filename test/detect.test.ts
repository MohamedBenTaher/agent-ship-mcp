import assert from 'node:assert/strict';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { detectProject } from '../src/pipeline.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('detect', () => {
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

  it('normalizes a React Native app', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const result = await detectProject(root);
    assert.equal(result.chosen?.framework, 'react-native');
    assert.equal(result.chosen?.identity.ios?.bundleId, 'com.example.harbor');
    assert.equal(result.chosen?.identity.android?.applicationId, 'com.example.harbor');
    assert.equal(result.chosen?.identity.version, '1.4.0');
    assert.equal(result.chosen?.identity.ios?.supportsIpad, false);
    assert.equal(result.chosen?.storeHints.privacyPolicyUrl, 'https://example.com/privacy');
    assert.equal(JSON.stringify(result.chosen).includes('do-not-store'), false);
    assert.equal(JSON.stringify(result.chosen).includes('ignored@example.com'), false);
  });

  it('normalizes a Flutter app to the same shape', async () => {
    const root = await stageFixture('flutter-basic');
    dirs.push(root);
    const result = await detectProject(root);
    assert.equal(result.chosen?.framework, 'flutter');
    assert.equal(result.chosen?.identity.displayName, 'harbor_flutter');
    assert.equal(result.chosen?.identity.version, '1.4.0');
    assert.equal(result.chosen?.identity.buildNumber, '12');
    assert.equal(result.chosen?.identity.ios?.bundleId, 'com.example.harbor');
    assert.equal(result.chosen?.identity.android?.applicationId, 'com.example.harbor');
    assert.ok(result.chosen?.locales.includes('en-US'));
    assert.equal(typeof result.chosen?.design.color.primary, 'string');
  });

  it('refuses an ambiguous repo', async () => {
    const root = await stageFixture('ambiguous');
    dirs.push(root);
    const result = await detectProject(root);
    assert.equal(result.chosen, undefined);
    assert.ok(result.findings.some((item) => item.id === 'project.framework.ambiguous'));
  });

  it('does not execute a dynamic Expo config', async () => {
    const root = await stageFixture('dynamic-rn');
    dirs.push(root);
    const result = await detectProject(root);
    assert.ok(result.findings.some((item) => item.id === 'project.identity.dynamic_config'));
    assert.equal(result.chosen?.identity.ios, undefined);
    assert.equal(path.basename(root).length > 0, true);
  });
});
