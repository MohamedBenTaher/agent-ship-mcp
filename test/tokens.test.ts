import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { detectProject, extractProjectDesign } from '../src/pipeline.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('tokens', () => {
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

  it('lets agentship.tokens.json override colors.xml', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.design.source, 'override');
    assert.equal(detected.chosen?.design.color.primary, '#F2C14E');
    assert.equal(detected.chosen?.design.color.background, '#102030');
    assert.notEqual(detected.chosen?.design.color.primary, '#AA0000');
    assert.equal(detected.chosen?.design.font.bundledFallback, true);
    assert.equal(detected.chosen?.design.font.substitution, 'Inter');
  });

  it('reads Flutter ColorScheme literals and keeps extracted colors when the font is bundled', async () => {
    const root = await stageFixture('flutter-basic');
    dirs.push(root);
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.design.source, 'extracted');
    assert.equal(detected.chosen?.design.color.primary.toLowerCase(), '#6750a4');
    assert.equal(detected.chosen?.design.color.background.toLowerCase(), '#ede7f6');
    assert.equal(detected.chosen?.design.font.bundledFallback, true);
    assert.equal(detected.chosen?.design.font.family, 'Inter');
    assert.equal(detected.chosen?.design.font.substitution, 'Inter');
    assert.equal(
      detected.findings.some((item) => item.id === 'design.tokens.inferred'),
      true,
    );
  });

  it('reads Expo splash, colors.xml, and asset catalogs without executing theme functions', async () => {
    const root = await stageFixture('rn-static-design');
    dirs.push(root);
    const outside = path.join(root, '..', `catalog-${path.basename(root)}`);
    dirs.push(outside);
    mkdirSync(path.join(outside, 'Primary.colorset'), { recursive: true });
    writeFileSync(
      path.join(outside, 'Primary.colorset', 'Contents.json'),
      JSON.stringify({
        colors: [
          {
            idiom: 'universal',
            color: {
              components: { red: '1.000', green: '1.000', blue: '1.000', alpha: '1.000' },
            },
          },
        ],
      }),
    );
    symlinkSync(
      path.join(outside, 'Primary.colorset'),
      path.join(root, 'ios', 'Harbor', 'Colors.xcassets', 'Primary.colorset'),
    );
    const detected = await detectProject(root);
    const color = detected.chosen?.design.color;
    assert.equal(detected.chosen?.design.source, 'extracted');
    assert.equal(color?.background.toLowerCase(), '#112233');
    assert.notEqual(color?.background.toLowerCase(), '#00aa00');
    assert.equal(color?.primary.toLowerCase(), '#aa0000');
    assert.notEqual(color?.primary.toLowerCase(), '#abcdef');
    assert.notEqual(color?.primary.toLowerCase(), '#ffffff');
    assert.equal(color?.accent.toLowerCase(), '#00bb77');
    assert.equal(color?.secondary.toLowerCase(), '#0080ff');
    assert.equal(color?.surface.toLowerCase(), '#010101');
    assert.notEqual(color?.text.toLowerCase(), '#111111');
    assert.equal(detected.chosen?.design.font.bundledFallback, true);
    assert.ok(detected.chosen?.design.font.substitution);
    assert.equal(
      detected.chosen?.design.logo?.path.endsWith(`${path.sep}assets${path.sep}icon.png`),
      true,
    );
  });

  it('lets a partial tokens file win one field and leave the rest extracted', async () => {
    const root = await stageFixture('rn-static-design');
    dirs.push(root);
    writeFileSync(
      path.join(root, 'agentship.tokens.json'),
      JSON.stringify({ color: { primary: '#F2C14E' } }),
    );
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.design.source, 'override');
    assert.equal(detected.chosen?.design.color.primary, '#F2C14E');
    assert.equal(detected.chosen?.design.color.background.toLowerCase(), '#112233');
    assert.equal(detected.chosen?.design.color.accent.toLowerCase(), '#00bb77');
    assert.equal(detected.chosen?.design.color.secondary.toLowerCase(), '#0080ff');
  });

  it('infers the dominant icon color when no color source exists', async () => {
    const root = await stageFixture('rn-inferred');
    dirs.push(root);
    const mipmap = path.join(root, 'android', 'app', 'src', 'main', 'res', 'mipmap-xxxhdpi');
    mkdirSync(mipmap, { recursive: true });
    await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 0, g: 200, b: 0 } },
    })
      .png()
      .toFile(path.join(mipmap, 'ic_launcher.png'));
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.design.source, 'inferred');
    assert.equal(detected.chosen?.design.color.primary.toLowerCase(), '#00c800');
    assert.equal(detected.chosen?.design.color.accent.toLowerCase(), '#00c800');
    assert.notEqual(detected.chosen?.design.color.primary.toLowerCase(), '#e8ff47');
    assert.equal(
      detected.chosen?.design.logo?.path.includes(`${path.sep}mipmap-xxxhdpi${path.sep}`),
      true,
    );
  });

  it('reads flutter_launcher_icons paths into the logo when the file exists', async () => {
    const root = await stageFixture('flutter-icons');
    dirs.push(root);
    const launcher = path.join(root, 'assets', 'brand');
    mkdirSync(launcher, { recursive: true });
    await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 20, g: 30, b: 40, alpha: 1 } },
    })
      .png()
      .toFile(path.join(launcher, 'launcher.png'));
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.framework, 'flutter');
    assert.equal(detected.chosen?.design.source, 'extracted');
    assert.equal(detected.chosen?.design.color.background.toLowerCase(), '#445566');
    assert.equal(
      detected.chosen?.design.logo?.path.endsWith(
        `${path.sep}assets${path.sep}brand${path.sep}launcher.png`,
      ),
      true,
    );
  });

  it('records an imported background as an override', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const extracted = await extractProjectDesign(root, `${root}/assets/splash.png`);
    assert.equal(extracted.tokens.backgroundOverride?.path.endsWith('splash.png'), true);
    assert.equal(extracted.tokens.backgroundOverride?.sha256.length, 64);
  });
});
