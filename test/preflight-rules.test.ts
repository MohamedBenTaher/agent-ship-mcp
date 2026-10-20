import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { MetadataDraft } from '../src/domain.js';
import { detectProject, runPreflight, runRenderScreenshots } from '../src/pipeline.js';
import { preflight } from '../src/preflight/run.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('rejection-risk linter', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('blocks a ranking claim in the name and an emoji in the Play title', async () => {
    const project = await prepared(dirs);
    const claim = await preflight({
      project,
      stores: ['apple'],
      locales: ['en-US'],
      drafts: [draft('apple', { name: 'Best Harbor', description: 'A list.', keywords: 'list' })],
    });
    const title = claim.findings.find((item) => item.id === 'metadata.title_claim');
    assert.equal(title?.severity, 'blocker');
    assert.equal(title?.field, 'name');

    const emoji = await preflight({
      project,
      stores: ['google'],
      locales: ['en-US'],
      drafts: [
        draft('google', {
          title: 'Harbor 🎉',
          shortDescription: 'A shared list.',
          fullDescription: 'A shared list.',
        }),
      ],
    });
    const mark = emoji.findings.find((item) => item.id === 'metadata.play_title.emoji');
    assert.equal(mark?.severity, 'blocker');
  });

  it('blocks a missing demo account when login is required', async () => {
    const project = await prepared(dirs);
    const result = await preflight({
      project,
      stores: ['apple'],
      requiresLogin: true,
      drafts: [
        draft('apple', {
          name: 'Harbor',
          description: 'A list.',
          keywords: 'list',
          supportUrl: 'https://example.com/support',
          privacyPolicyUrl: 'https://example.com/privacy',
        }),
      ],
    });
    const missing = result.findings.find((item) => item.id === 'apple.demo_account.missing');
    assert.equal(missing?.severity, 'blocker');
  });

  it('warns when iPad support cannot be read', async () => {
    const project = await prepared(dirs);
    project.identity.ios = {
      bundleId: project.identity.ios?.bundleId ?? 'com.example.harbor',
      supportsIpad: 'unknown',
    };
    const result = await preflight({ project, stores: ['apple'] });
    const warning = result.findings.find((item) => item.id === 'apple.ipad.support_unknown');
    assert.equal(warning?.severity, 'warning');
  });

  it('keeps a blocker when that id is passed as an acknowledged warning', async () => {
    const root = await stageFixture('rn-gaps');
    dirs.push(root);
    await detectProject(root);
    const result = await runPreflight({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
    });
    const blocked = result.findings.find((item) => item.id === 'apple.privacy_policy_url.missing');
    assert.equal(blocked?.severity, 'blocker');
    const detected = await detectProject(root);
    if (!detected.chosen) {
      throw new Error('fixture did not detect');
    }
    const again = await preflight({
      project: detected.chosen,
      stores: ['apple'],
      locales: ['en-US'],
      acknowledgedWarningIds: ['apple.privacy_policy_url.missing'],
    });
    assert.equal(
      again.findings.some(
        (item) => item.id === 'apple.privacy_policy_url.missing' && item.severity === 'blocker',
      ),
      true,
    );
  });

  it('warns when a capture would be upscaled more than 1.5×', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-upscale-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'tiny.png'), 20, 20);
    await detectProject(root);
    const rendered = await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'tiny', path: path.join(captures, 'tiny.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'tiny', locale: 'en-US', headline: 'The shared list', subhead: 'Household' },
      ],
    });
    const warning = rendered.findings.find((item) => item.id === 'asset.capture.upscale');
    assert.equal(warning?.severity, 'warning');
  });

  it('sees caption text in preflight', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-caption-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await detectProject(root);
    await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        { captureId: 'list', locale: 'en-US', headline: 'The best list', subhead: 'Household' },
      ],
    });
    const result = await runPreflight({
      projectRoot: root,
      stores: ['apple'],
      locales: ['en-US'],
    });
    const wording = result.findings.find(
      (item) => item.id === 'metadata.policy_wording' && item.field === 'headline',
    );
    assert.equal(wording?.severity, 'warning');
    assert.match(wording?.message ?? '', /best/);
  });
});

async function prepared(dirs: string[]) {
  const root = await stageFixture('react-native-basic');
  dirs.push(root);
  const detected = await detectProject(root);
  if (!detected.chosen) {
    throw new Error('fixture did not detect');
  }
  return detected.chosen;
}

function draft(store: 'apple' | 'google', fields: Record<string, string>): MetadataDraft {
  return { store, locale: 'en-US', fields, groundedIn: ['user'] };
}
