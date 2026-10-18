import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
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
    assert.equal(detected.chosen?.design.color.primary, '#F2C14E');
    assert.equal(detected.chosen?.design.color.background, '#102030');
    assert.notEqual(detected.chosen?.design.color.primary, '#AA0000');
  });

  it('reads Flutter ColorScheme literals', async () => {
    const root = await stageFixture('flutter-basic');
    dirs.push(root);
    const detected = await detectProject(root);
    assert.equal(detected.chosen?.design.color.primary.toLowerCase(), '#6750a4');
    assert.equal(detected.chosen?.design.color.background.toLowerCase(), '#ede7f6');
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
