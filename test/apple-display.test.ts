import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { detectProject, runPreflight } from '../src/pipeline.js';
import { appleScreenshotDisplayType } from '../src/stores/apple-submit.js';
import { cleanup, stageFixture, useHome } from './helpers.js';

describe('Apple screenshot display type', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('keeps the class conflict as a warning and does not confirm a display type', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const result = await runPreflight({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
    });
    const warning = result.findings.find((item) => item.id === 'apple.screenshot_class.conflict');
    assert.equal(warning?.severity, 'warning');
    assert.equal(appleScreenshotDisplayType('apple.iphone'), 'APP_IPHONE_61');
    assert.equal(appleScreenshotDisplayType('apple.ipad'), 'APP_IPAD_PRO_3GEN_129');
    assert.equal(
      result.findings.some(
        (item) => item.id === 'apple.screenshot_class.conflict' && item.severity === 'blocker',
      ),
      false,
    );
  });
});
