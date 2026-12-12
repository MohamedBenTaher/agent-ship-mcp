import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import sharp from 'sharp';
import { LaunchKitRefusal, writeLaunchKit } from '../src/launch/kit.js';
import {
  detectProject,
  getPacket,
  runBuildMetadata,
  runExportLaunchKit,
  runMonitor,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const GIF_BYTE_LIMIT = 15 * 1024 * 1024;

describe('export_launch_kit', () => {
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

  it('exports a complete kit and manifest from a sealed packet', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'launch-captures-'));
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
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'The shared list',
          subhead: 'What the household needs',
        },
        {
          captureId: 'detail',
          locale: 'en-US',
          headline: 'One item',
          subhead: 'Checked off together',
        },
      ],
    });
    await runRenderFeature({
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    await runBuildMetadata({
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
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
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.ok(sealed.packetId);
    assert.ok(sealed.dir);
    assert.ok(sealed.manifest);

    await assert.rejects(
      () => runExportLaunchKit(sealed.packetId ?? ''),
      (error: unknown) => {
        assert.ok(error instanceof LaunchKitRefusal);
        assert.equal(error.code, 'launch_kit.not_approved');
        assert.match(error.message, /not approved/);
        assert.match(error.message, /wrote nothing/);
        return true;
      },
    );
    assert.equal(existsSync(path.join(sealed.dir, 'launch-kit')), false);

    process.env.AGENTSHIP_MOCK_STATES = 'IN_REVIEW';
    await runMonitor(sealed.packetId);
    await assert.rejects(
      () => runExportLaunchKit(sealed.packetId ?? ''),
      /launch_kit.not_approved/,
    );
    assert.equal(existsSync(path.join(sealed.dir, 'launch-kit')), false);

    process.env.AGENTSHIP_MOCK_STATES = 'WAITING_FOR_REVIEW';
    await runMonitor(sealed.packetId);
    await assert.rejects(
      () => runExportLaunchKit(sealed.packetId ?? ''),
      /launch_kit.not_approved/,
    );
    assert.equal(existsSync(path.join(sealed.dir, 'launch-kit')), false);

    process.env.AGENTSHIP_MOCK_STATES = 'NOT_A_REAL_STATE';
    await runMonitor(sealed.packetId);
    await assert.rejects(
      () => runExportLaunchKit(sealed.packetId ?? ''),
      /launch_kit.not_approved/,
    );
    assert.equal(existsSync(path.join(sealed.dir, 'launch-kit')), false);

    delete process.env.AGENTSHIP_MOCK_STATES;
    process.env.AGENTSHIP_RECORDED_STATES = 'apple=PENDING_DEVELOPER_RELEASE,google=inProgress';
    const monitored = await runMonitor(sealed.packetId);
    assert.equal(monitored.states.find((state) => state.store === 'apple')?.internal, 'approved');
    assert.equal(
      monitored.states.find((state) => state.store === 'apple')?.raw,
      'PENDING_DEVELOPER_RELEASE',
    );
    assert.equal(monitored.states.find((state) => state.store === 'google')?.internal, 'approved');
    delete process.env.AGENTSHIP_RECORDED_STATES;

    const result = await runExportLaunchKit(sealed.packetId);
    assert.equal(result.dir, path.join(sealed.dir, 'launch-kit'));
    assert.equal(result.manifest.packetId, sealed.packetId);
    assert.equal(result.manifest.stage, 'sealed');
    assert.equal(result.manifest.appName, 'Harbor');
    assert.equal(result.manifest.version, '1.4.0');
    assert.match(result.manifest.stateLabel, /Approved, not released/);
    assert.deepEqual(result.manifest.omitted, []);
    assert.deepEqual(
      result.files.map((file) => path.relative(result.dir, file)).sort(),
      result.manifest.files.map((file) => file.path).sort(),
    );
    for (const file of result.files) {
      assert.equal(existsSync(file), true);
    }
    const onDisk = JSON.parse(readFileSync(path.join(result.dir, 'manifest.json'), 'utf8')) as {
      packetId: string;
    };
    assert.equal(onDisk.packetId, sealed.packetId);
    assert.equal(JSON.stringify(onDisk).includes(root), false);

    const pngs = result.files.filter((file) => file.includes(`${path.sep}before-after${path.sep}`));
    const sourcePngs = pngs.filter((file) => path.basename(file).includes('-source.'));
    const renderedPngs = pngs.filter((file) => !path.basename(file).includes('-source.'));
    const expectedRendered = sealed.manifest.assets.filter(
      (asset) =>
        !asset.variant ||
        sealed.manifest?.creativePicks?.[`${asset.slot}:${asset.locale}`] === asset.variant,
    ).length;
    assert.equal(renderedPngs.length, expectedRendered);
    assert.ok(
      sealed.manifest.assets.some((asset) => asset.variant === 'b'),
      'packet should carry both creative variants',
    );
    assert.equal(
      pngs.some((file) => path.basename(file).includes('apple-product_page_header')),
      true,
    );
    assert.equal(
      sourcePngs.length,
      sealed.manifest.assets.filter(
        (asset) =>
          asset.captureIds.length > 0 &&
          (!asset.variant ||
            sealed.manifest?.creativePicks?.[`${asset.slot}:${asset.locale}`] === asset.variant),
      ).length,
    );
    const listed = sealed.manifest.captures?.find((capture) => capture.id === 'list');
    assert.ok(listed);
    assert.equal(JSON.stringify(sealed.manifest).includes(captures), false);
    const sourceFile = sourcePngs.find((file) => path.basename(file).includes('list'));
    assert.ok(sourceFile);
    assert.ok(readFileSync(sourceFile).equals(readFileSync(path.join(sealed.dir, listed.path))));
    const renderedFile = renderedPngs.find(
      (file) =>
        path.basename(file).includes('list') && path.basename(file).includes('apple-iphone'),
    );
    assert.ok(renderedFile);
    assert.equal(readFileSync(sourceFile).equals(readFileSync(renderedFile)), false);
    assert.equal(
      pngs.some((file) => path.basename(file).includes('play-feature_graphic')),
      true,
    );

    const status = readFileSync(path.join(result.dir, 'status.md'), 'utf8');
    assert.match(status, /Harbor/);
    assert.match(status, /1\.4\.0/);
    assert.match(status, new RegExp(sealed.packetId));
    assert.match(status, /apple, google/);
    assert.match(status, /Approved, not released/);
    assert.match(status, /15 MB/);
    assert.match(status, /## Listing/);
    assert.match(status, /## Checklist/);
    assert.match(status, /source capture/);
    assert.equal(status.includes('not stored'), false);
    assert.match(status, /^- State: Approved, not released\./m);

    const post = readFileSync(path.join(result.dir, 'post.md'), 'utf8');
    assert.match(post, /Harbor 1\.4\.0/);
    assert.match(post, /shared list/);
    assert.match(post, /It was not posted/);
    assert.equal(/#1|downloads|five stars|best app/i.test(post), false);

    const gifPath = path.join(result.dir, 'preview.gif');
    const gif = await sharp(gifPath, { animated: true }).metadata();
    assert.equal(gif.format, 'gif');
    assert.ok((gif.pages ?? 0) >= 2);
    assert.ok((gif.width ?? 0) <= 1200);
    assert.ok((gif.pageHeight ?? 0) <= 1200);
    assert.ok((gif.delay ?? [1000]).every((value) => value === 1000));
    assert.ok(statSync(gifPath).size < GIF_BYTE_LIMIT);
    const recorded = getPacket(sealed.packetId).status;
    assert.equal(recorded.find((item) => item.store === 'apple')?.internal, 'approved');
    assert.equal(recorded.find((item) => item.store === 'google')?.internal, 'approved');

    const oneFrame = await writeLaunchKit({
      manifest: {
        ...sealed.manifest,
        assets: sealed.manifest.assets.filter((asset) => asset.slot === 'apple.iphone').slice(0, 1),
      },
      status: [],
      packetDirectory: sealed.dir,
    });
    assert.equal(
      oneFrame.files.some((file) => file.endsWith('preview.gif')),
      false,
    );
    assert.equal(existsSync(path.join(oneFrame.dir, 'preview.gif')), false);
    assert.equal(oneFrame.manifest.omitted[0]?.path, 'preview.gif');
    const omittedStatus = readFileSync(path.join(oneFrame.dir, 'status.md'), 'utf8');
    assert.match(omittedStatus, /fewer than two screenshot frames/);
    const ranked = structuredClone(sealed.manifest);
    for (const store of ['apple', 'google'] as const) {
      const fields = ranked.metadata[store]?.['en-US'];
      if (!fields) {
        continue;
      }
      fields.description = 'The best list of what the household needs.';
      if (fields.fullDescription !== undefined) {
        fields.fullDescription = 'The best list of what the household needs.';
      }
      if (fields.shortDescription !== undefined) {
        fields.shortDescription = 'The best list.';
      }
    }
    const drafted = await writeLaunchKit({
      manifest: ranked,
      status: [
        { store: 'apple', internal: 'approved', raw: 'PENDING_DEVELOPER_RELEASE' },
        { store: 'google', internal: 'approved', raw: 'inProgress' },
      ],
      packetDirectory: sealed.dir,
    });
    const rankedPost = readFileSync(path.join(drafted.dir, 'post.md'), 'utf8');
    assert.equal(/\bbest\b/i.test(rankedPost), false);
    assert.match(rankedPost, /It was not posted/);
  });

  it('refuses a draft packet and writes nothing', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const drafted = await runSeal({
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: false,
      confirmPrivacy: false,
      requiresLogin: false,
    });
    assert.equal(drafted.manifest?.stage, 'draft');
    assert.ok(drafted.packetId);
    await assert.rejects(
      () => runExportLaunchKit(drafted.packetId ?? ''),
      (error: unknown) => {
        assert.ok(error instanceof LaunchKitRefusal);
        assert.equal(error.code, 'launch_kit.not_approved');
        assert.match(error.message, /still draft/);
        assert.match(error.message, /approved or released/);
        assert.match(error.message, /wrote nothing/);
        return true;
      },
    );
    assert.equal(existsSync(path.join(drafted.dir ?? '', 'launch-kit')), false);
    assert.equal(getPacket(drafted.packetId).manifest.stage, 'draft');
  });

  it('errors cleanly when the packet id is missing', async () => {
    await assert.rejects(() => runExportLaunchKit('missing-packet'), /No packet missing-packet/);
    assert.equal(existsSync(path.join(home, 'packets', 'missing-packet')), false);
  });
});
