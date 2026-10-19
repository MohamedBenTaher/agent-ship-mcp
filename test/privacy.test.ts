import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { DataPractice, Store } from '../src/domain.js';
import { blockers } from '../src/domain.js';
import {
  detectProject,
  runBuildMetadata,
  runMapDifferences,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
  runSubmit,
} from '../src/pipeline.js';
import { assessDataTypeMap } from '../src/privacy/map.js';
import { projectPrivacy } from '../src/privacy/project.js';
import { loadSnapshot } from '../src/snapshot.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

function practice(dataTypeId: string): DataPractice {
  return {
    dataTypeId,
    collected: true,
    shared: false,
    linkedToUser: true,
    usedForTracking: false,
    optional: false,
    ephemeral: false,
    purposes: ['app_functionality'],
  };
}

describe('privacy crosswalk', () => {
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

  it('covers official labels in both directions and warns on unverified rows', () => {
    const map = loadSnapshot().data_type_map;
    assert.ok(map);
    const open = assessDataTypeMap(map, []);
    assert.deepEqual(open.gaps, []);
    const email = map.rows.find((row) => row.id === 'email');
    assert.equal(email?.status, 'verified');
    assert.equal(email?.apple?.label, 'Email Address');
    assert.equal(email?.google?.label, 'Email address');
    const precise = map.rows.find((row) => row.id === 'precise_location');
    assert.equal(precise?.status, 'unverified');
    assert.equal(precise?.apple?.label, 'Precise Location');
    assert.equal(precise?.google?.label, 'Precise location');
    const hands = map.rows.find((row) => row.id === 'hands');
    assert.equal(hands?.status, 'unverified');
    assert.equal(hands?.apple?.label, 'Hands');
    assert.equal(hands?.google, undefined);
    const files = map.rows.find((row) => row.id === 'files_and_docs');
    assert.equal(files?.status, 'unverified');
    assert.equal(files?.apple, undefined);
    assert.equal(files?.google?.label, 'Files and docs');

    const warned = assessDataTypeMap(map, [practice('precise_location')]);
    const warning = warned.findings.find((item) => item.id === 'privacy.map.unverified');
    assert.equal(warning?.severity, 'warning');
    assert.match(warning?.message ?? '', /precise_location/);
    assert.equal(blockers(warned.findings).length, 0);

    const gapped = assessDataTypeMap(
      {
        ...map,
        rows: map.rows.filter((row) => row.apple?.label !== 'Name' && row.google?.label !== 'Name'),
      },
      [],
    );
    const incomplete = gapped.findings.find((item) => item.id === 'privacy.map.incomplete');
    assert.equal(incomplete?.severity, 'blocker');
    assert.match(incomplete?.message ?? '', /Apple "Name"/);
    assert.match(incomplete?.message ?? '', /Google Play "Name"/);
  });

  it('seals a complete fixture, blocks an unmapped type, and does not block an unverified row', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-privacy-'));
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
    const acknowledgeWarningIds = gate.findings
      .filter((item) => item.severity === 'warning')
      .map((item) => item.id);
    const sealInput = {
      projectRoot: root,
      stores: ['apple', 'google'] as Store[],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds,
    };

    runMapDifferences({ projectRoot: root, practices: [practice('email')] });
    const sealed = await runSeal(sealInput);
    assert.equal(sealed.manifest?.submittable, true);
    assert.equal(sealed.manifest?.stage, 'sealed');
    assert.equal(
      sealed.findings.some((item) => item.id === 'privacy.map.incomplete'),
      false,
    );
    assert.equal(
      sealed.findings.some((item) => item.id === 'privacy.unmapped'),
      false,
    );
    const csv = sealed.manifest?.privacy.playCsv ?? '';
    assert.equal(csv.includes('NOT SUBMITTABLE'), false);
    assert.equal(csv.includes('PSL_EMAIL'), false);
    assert.match(csv, /Email address/);
    const sheet = JSON.stringify(sealed.manifest?.privacy.appleSheet);
    assert.match(sheet, /Email Address/);
    assert.ok(sealed.packetId);
    const live = await runSubmit({
      packetId: sealed.packetId,
      stores: ['apple', 'google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
    });
    assert.equal(live.results[0]?.status, 'needs_human');
    assert.equal(live.results[0]?.credentials, 'missing');
    assert.deepEqual(live.results[0]?.executed, []);
    assert.equal(live.results[1]?.status, 'needs_human');
    assert.deepEqual(live.results[1]?.executed, []);

    runMapDifferences({ projectRoot: root, practices: [practice('precise_location')] });
    const warned = await runSeal(sealInput);
    const warning = warned.findings.find((item) => item.id === 'privacy.map.unverified');
    assert.equal(warning?.severity, 'warning');
    assert.match(warning?.message ?? '', /precise_location/);
    assert.equal(
      warned.findings.some((item) => item.severity === 'blocker'),
      false,
    );
    assert.equal(warned.manifest?.submittable, true);
    assert.equal(warned.manifest?.stage, 'sealed');

    runMapDifferences({ projectRoot: root, practices: [practice('not_a_store_type')] });
    const blocked = await runSeal(sealInput);
    const unmapped = blocked.findings.find((item) => item.id === 'privacy.unmapped');
    assert.equal(unmapped?.severity, 'blocker');
    assert.match(unmapped?.message ?? '', /not_a_store_type/);
    assert.match(unmapped?.message ?? '', /Apple: missing/);
    assert.match(unmapped?.message ?? '', /Google Play: missing/);
    assert.match(unmapped?.fix ?? '', /not_a_store_type/);
    assert.equal(blocked.manifest?.submittable, false);
    assert.equal(blocked.manifest?.stage, 'draft');
    assert.match(blocked.manifest?.privacy.playCsv ?? '', /NOT SUBMITTABLE/);
    assert.match(blocked.manifest?.privacy.playCsv ?? '', /not_a_store_type/);

    const projected = projectPrivacy({ practices: [practice('not_a_store_type')] });
    assert.equal(projected.playCsv.includes('PSL_'), false);
  });
});
