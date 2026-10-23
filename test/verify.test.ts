import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getPacket } from '../src/pipeline.js';
import { resetStoreReader } from '../src/stores/reader.js';
import { runVerify } from '../src/verify/verify.js';
import { cleanup, useHome } from './helpers.js';
import { sealHarborPacket } from './seal-flow.js';

describe('verify', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
    delete process.env.AGENTSHIP_STORE_FIXTURES;
    delete process.env.AGENTSHIP_ALLOW_LIVE_READ;
    resetStoreReader();
  });

  afterEach(async () => {
    delete process.env.AGENTSHIP_STORE_FIXTURES;
    delete process.env.AGENTSHIP_ALLOW_LIVE_READ;
    resetStoreReader();
    await cleanup(...dirs);
    dirs.length = 0;
  });

  async function storeFixtures(payloads: {
    apple?: Record<string, unknown>;
    google?: Record<string, unknown>;
  }): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), 'agentship-verify-fixtures-'));
    dirs.push(directory);
    for (const [store, payload] of Object.entries(payloads)) {
      if (payload) {
        await writeFile(path.join(directory, `${store}.json`), JSON.stringify(payload));
      }
    }
    process.env.AGENTSHIP_STORE_FIXTURES = directory;
    resetStoreReader();
    return directory;
  }

  it('reports recorded store state without drift and never mutates the packet', async () => {
    const sealed = await sealHarborPacket(dirs);
    await storeFixtures({
      apple: { raw: 'IN_REVIEW', version: '1.4.0', bundleId: 'com.example.harbor' },
    });
    const before = JSON.stringify(getPacket(sealed.packetId));
    const report = await runVerify({ packetId: sealed.packetId, stores: ['apple'] });
    assert.equal(report.reader, 'recorded');
    assert.equal(report.states[0]?.internal, 'in_review');
    assert.equal(report.states[0]?.source, 'recorded');
    assert.equal(typeof report.payloadHashes.apple, 'string');
    assert.equal(
      report.findings.some((item) => item.id === 'verify.version.drift'),
      false,
    );
    assert.ok(
      report.findings.every((item) => ['packet', 'snapshot', 'live'].includes(item.source)),
    );
    assert.ok(report.clickSteps.some((step) => step.store === 'apple'));
    assert.equal(JSON.stringify(getPacket(sealed.packetId)), before);
  });

  it('reports version drift as a blocker', async () => {
    const sealed = await sealHarborPacket(dirs);
    await storeFixtures({ apple: { raw: 'IN_REVIEW', version: '9.9.9' } });
    const report = await runVerify({ packetId: sealed.packetId, stores: ['apple'] });
    const drift = report.findings.find((item) => item.id === 'verify.version.drift');
    assert.ok(drift);
    assert.equal(drift.severity, 'blocker');
    assert.equal(drift.source, 'live');
  });

  it('keeps unknown and unreadable store state visible without inventing success', async () => {
    const sealed = await sealHarborPacket(dirs);
    await storeFixtures({ apple: { raw: 'A_STATE_FROM_THE_FUTURE' } });
    const unknownReport = await runVerify({ packetId: sealed.packetId, stores: ['apple'] });
    assert.equal(unknownReport.states[0]?.internal, 'unknown');
    assert.ok(unknownReport.findings.some((item) => item.id === 'verify.state.unknown'));

    delete process.env.AGENTSHIP_STORE_FIXTURES;
    resetStoreReader();
    const unreadable = await runVerify({ packetId: sealed.packetId, stores: ['apple'] });
    assert.equal(unreadable.reader, 'live');
    assert.ok(unreadable.findings.some((item) => item.id === 'verify.store.unreadable'));
    assert.deepEqual(unreadable.payloadHashes, {});
  });

  it('persists privacy security answers into the packet and CSV', async () => {
    const sealed = await sealHarborPacket(dirs, 'react-native-basic', {
      encryptionInTransit: true,
      deletionMechanism: false,
    });
    const manifest = JSON.parse(await readFile(path.join(sealed.dir, 'manifest.json'), 'utf8')) as {
      privacy?: { security?: Record<string, boolean> };
    };
    assert.deepEqual(manifest.privacy?.security, {
      encryptionInTransit: true,
      deletionMechanism: false,
    });
    const csv = await readFile(path.join(sealed.dir, 'play-data-safety.csv'), 'utf8');
    assert.match(csv, /# encryption_in_transit: true/);
    assert.match(csv, /# deletion_mechanism: false/);
  });
});
