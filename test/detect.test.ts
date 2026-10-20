import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { detectProject } from '../src/pipeline.js';
import { easSecretsIgnored } from '../src/project/read.js';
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
    assert.equal(result.chosen?.identity.ios?.ascAppId, '123456789');
    assert.equal(easSecretsIgnored(root), true);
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
    assert.equal(result.chosen?.locales.includes('ja'), false);
    assert.equal(path.basename(root).length > 0, true);
  });

  it('returns both monorepo roots and stops at depth 3', async () => {
    const root = await stageFixture('monorepo');
    dirs.push(root);
    const result = await detectProject(root);
    assert.equal(result.chosen, undefined);
    assert.ok(result.findings.some((item) => item.id === 'project.framework.ambiguous'));
    const bases = result.candidates.map((item) => path.basename(item.root));
    assert.ok(bases.includes('shop'));
    assert.ok(bases.includes('rider'));
    assert.ok(bases.includes('mobile'));
    assert.equal(bases.includes('see'), false);
    const frameworks = new Set(result.candidates.map((item) => item.framework));
    assert.ok(frameworks.has('react-native'));
    assert.ok(frameworks.has('flutter'));
    const shop = result.candidates.find((item) => path.basename(item.root) === 'shop');
    const rider = result.candidates.find((item) => path.basename(item.root) === 'rider');
    assert.equal(shop?.framework, 'react-native');
    assert.equal(rider?.framework, 'flutter');
    assert.equal(shop?.root.includes(`${path.sep}apps${path.sep}shop`), true);
    assert.equal(rider?.root.includes(`${path.sep}apps${path.sep}rider`), true);
  });

  it('does not walk a symlink to node_modules', async () => {
    const root = await stageFixture('linked-workspace');
    dirs.push(root);
    const sneaky = path.join(root, 'node_modules', 'sneaky');
    mkdirSync(sneaky, { recursive: true });
    writeFileSync(
      path.join(sneaky, 'package.json'),
      JSON.stringify({ name: 'sneaky', dependencies: { 'react-native': '0.76.0' } }),
    );
    writeFileSync(
      path.join(sneaky, 'app.json'),
      JSON.stringify({ expo: { name: 'Sneaky', ios: { bundleIdentifier: 'com.example.sneaky' } } }),
    );
    symlinkSync(sneaky, path.join(root, 'apps', 'sneaky'));
    const result = await detectProject(root);
    assert.equal(
      result.findings.some((item) => item.id === 'project.framework.ambiguous'),
      false,
    );
    assert.equal(result.chosen?.framework, 'react-native');
    assert.equal(path.basename(result.chosen?.root ?? ''), 'mobile');
    assert.equal(
      result.candidates.some(
        (item) => item.root.includes('node_modules') || item.root.endsWith(`${path.sep}sneaky`),
      ),
      false,
    );
  });

  it('reads static Expo locales and eas.json ascAppId without the password', async () => {
    const root = await stageFixture('expo-locales');
    dirs.push(root);
    const result = await detectProject(root);
    assert.equal(result.chosen?.framework, 'react-native');
    assert.ok(result.chosen?.locales.includes('en-US'));
    assert.ok(result.chosen?.locales.includes('ja'));
    assert.equal(result.chosen?.locales.includes('fr'), false);
    assert.equal(result.chosen?.identity.ios?.ascAppId, '987654321');
    assert.equal(result.chosen?.identity.ios?.bundleId, 'com.example.locales');
    assert.equal(easSecretsIgnored(root), true);
    const serialized = JSON.stringify(result.chosen);
    assert.equal(serialized.includes('super-secret-password'), false);
    assert.equal(serialized.includes('person@example.com'), false);
  });

  it('reads a bare React Native tree that has no app.json', async () => {
    const root = await stageFixture('rn-bare');
    dirs.push(root);
    const iconDir = path.join(root, 'ios', 'Bare', 'Images.xcassets', 'AppIcon.appiconset');
    mkdirSync(iconDir, { recursive: true });
    await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 9, g: 8, b: 7, alpha: 1 } },
    })
      .png()
      .toFile(path.join(iconDir, 'Icon-1024.png'));
    const result = await detectProject(root);
    assert.equal(result.chosen?.framework, 'react-native');
    assert.equal(result.chosen?.sources.includes('app.json'), false);
    assert.equal(result.chosen?.identity.ios?.bundleId, 'com.example.bare');
    assert.equal(result.chosen?.identity.android?.applicationId, 'com.example.bare');
    assert.equal(result.chosen?.identity.version, '1.2.0');
    assert.equal(result.chosen?.identity.buildNumber, '7');
    assert.equal(result.chosen?.identity.ios?.supportsIpad, false);
    assert.equal(result.chosen?.identity.ios?.ascAppId, undefined);
    assert.equal(result.chosen?.design.logo?.path.includes('AppIcon.appiconset'), true);
  });

  it('keeps the Flutter defaultConfig id when product flavors declare others', async () => {
    const root = await stageFixture('flutter-flavors');
    dirs.push(root);
    const brand = path.join(root, 'assets', 'brand');
    mkdirSync(brand, { recursive: true });
    await sharp({
      create: {
        width: 12,
        height: 12,
        channels: 4,
        background: { r: 4, g: 5, b: 6, alpha: 1 },
      },
    })
      .png()
      .toFile(path.join(brand, 'launcher.png'));
    const result = await detectProject(root);
    assert.equal(result.chosen?.framework, 'flutter');
    assert.equal(result.chosen?.identity.displayName, 'flavor_harbor');
    assert.equal(result.chosen?.identity.version, '2.0.0');
    assert.equal(result.chosen?.identity.buildNumber, '8');
    assert.equal(result.chosen?.identity.android?.applicationId, 'com.example.flavors');
    assert.equal(result.chosen?.identity.ios?.bundleId, 'com.example.flavors');
    assert.equal(result.chosen?.identity.ios?.supportsIpad, false);
    assert.equal(
      result.chosen?.design.logo?.path.endsWith(
        `${path.sep}assets${path.sep}brand${path.sep}launcher.png`,
      ),
      true,
    );
    assert.equal(result.chosen?.design.color.background.toLowerCase(), '#203040');
    const serialized = JSON.stringify(result.chosen);
    assert.equal(serialized.includes('com.example.flavors.free'), false);
    assert.equal(serialized.includes('9.9.9'), false);
  });
});
