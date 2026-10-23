import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { savePacket, saveSubmitStep, statusCount } from '../src/db.js';
import { hashManifest, type PacketManifest } from '../src/domain.js';
import { packetDir } from '../src/home.js';
import type { Clock } from '../src/monitor/wait.js';
import {
  applyJitter,
  MONITOR_CAP_MS,
  monitorBudget,
  POLL_INTERVAL_PROCESSING_MS,
  SERVER_ERROR_BACKOFF_MS,
} from '../src/monitor/wait.js';
import { runMonitor } from '../src/pipeline.js';
import type { HttpClient, HttpResponse } from '../src/stores/http.js';
import { resetJwtCache } from '../src/stores/jwt.js';
import { mapPlayReleaseStatus } from '../src/stores/poll.js';
import { cleanup, useHome } from './helpers.js';

describe('monitor wait', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
    resetJwtCache();
  });

  afterEach(async () => {
    delete process.env.AGENTSHIP_MOCK_STATES;
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('keeps waitMs 0 to one poll and caps a long wait at 30 minutes', async () => {
    assert.equal(monitorBudget(undefined), 0);
    assert.equal(monitorBudget(0), 0);
    assert.equal(monitorBudget(31 * 60 * 1000), MONITOR_CAP_MS);
    assert.equal(
      applyJitter(10_000, () => 0),
      9_000,
    );
    assert.equal(
      applyJitter(10_000, () => 1),
      11_000,
    );

    const manifest = saveMonitorPacket(['apple']);
    process.env.AGENTSHIP_MOCK_STATES = 'PROCESSING_FOR_APP_STORE';
    const once = fakeClock();
    const first = await runMonitor(manifest.id, { waitMs: 0, clock: once, random: () => 0 });
    assert.equal(first.states[0]?.internal, 'approved');
    assert.deepEqual(once.sleeps, []);
    assert.equal(statusCount(manifest.id, 'apple'), 1);

    const clock = fakeClock();
    await runMonitor(manifest.id, {
      waitMs: 31 * 60 * 1000,
      clock,
      random: () => 0,
    });
    const step = Math.round(POLL_INTERVAL_PROCESSING_MS * 0.9);
    const waited = clock.sleeps.reduce((sum, ms) => sum + ms, 0);
    assert.ok(clock.sleeps.length > 1);
    assert.ok(clock.sleeps.every((ms) => ms === step));
    assert.ok(waited <= MONITOR_CAP_MS);
    assert.ok(waited + step > MONITOR_CAP_MS);
  });

  it('takes one confirming read when the packet is already terminal', async () => {
    const manifest = saveMonitorPacket(['apple']);
    process.env.AGENTSHIP_MOCK_STATES = 'READY_FOR_SALE,IN_REVIEW,REJECTED';
    await runMonitor(manifest.id);
    assert.equal(statusCount(manifest.id, 'apple'), 1);
    const clock = fakeClock();
    const confirmed = await runMonitor(manifest.id, {
      waitMs: 120_000,
      clock,
      random: () => 0,
    });
    assert.equal(confirmed.states[0]?.raw, 'IN_REVIEW');
    assert.equal(statusCount(manifest.id, 'apple'), 2);
    assert.deepEqual(clock.sleeps, []);
  });

  it('waits on Retry-After for a 429 and backs off once on 5xx', async () => {
    const manifest = saveMonitorPacket(['apple']);
    const pem = installAppleKey(dirs[0] ?? '');
    saveSubmitStep({
      packetId: manifest.id,
      store: 'apple',
      operation: 'apple.ensure_version',
      resourceId: 'version-1',
    });
    let calls = 0;
    const http: HttpClient = async () => {
      calls += 1;
      if (calls === 1) {
        return { status: 429, body: `slow down ${pem}`, headers: { 'retry-after': '4' } };
      }
      return versionResponse('IN_REVIEW');
    };
    const clock = fakeClock();
    const waited = await runMonitor(manifest.id, {
      waitMs: 60_000,
      clock,
      random: () => 0,
      http,
    });
    assert.deepEqual(clock.sleeps, [4_000]);
    assert.equal(calls, 2);
    assert.equal(waited.states[0]?.internal, 'in_review');
    assert.equal(JSON.stringify(waited).includes('BEGIN PRIVATE KEY'), false);
    assert.equal(JSON.stringify(waited).includes(pem), false);

    calls = 0;
    const failing: HttpClient = async () => {
      calls += 1;
      return { status: 503, body: `down ${pem}`, headers: {} };
    };
    const backoff = fakeClock();
    const failed = await runMonitor(manifest.id, { waitMs: 0, clock: backoff, http: failing });
    assert.deepEqual(backoff.sleeps, [SERVER_ERROR_BACKOFF_MS]);
    assert.equal(calls, 2);
    assert.equal(failed.states[0]?.internal, 'failed_retryable');
    assert.equal(JSON.stringify(failed).includes(pem), false);
  });

  it('leaves unknown Play text unknown', async () => {
    assert.equal(mapPlayReleaseStatus('not-a-real-play-status'), 'unknown');
    assert.notEqual(mapPlayReleaseStatus('not-a-real-play-status'), 'approved');

    const manifest = saveMonitorPacket(['google']);
    installPlayKey(dirs[0] ?? '');
    saveSubmitStep({
      packetId: manifest.id,
      store: 'google',
      operation: 'google.commit',
      resourceId: 'edit-0',
      detail: { versionCode: 12, track: 'production' },
    });
    const http: HttpClient = async (request) => {
      if (request.url.includes('oauth2.googleapis.com')) {
        return { status: 200, body: JSON.stringify({ access_token: 'tok-test' }), headers: {} };
      }
      if (request.method === 'POST' && request.url.endsWith('/edits')) {
        return { status: 200, body: JSON.stringify({ id: 'edit-1' }), headers: {} };
      }
      if (request.method === 'GET' && request.url.includes('/tracks/')) {
        return {
          status: 200,
          body: JSON.stringify({
            releases: [{ versionCodes: ['12'], status: 'not-a-real-play-status' }],
          }),
          headers: {},
        };
      }
      if (request.method === 'DELETE') {
        return { status: 204, body: '', headers: {} };
      }
      return { status: 404, body: '{}', headers: {} };
    };
    const clock = fakeClock();
    const polled = await runMonitor(manifest.id, { waitMs: 0, clock, http });
    assert.equal(polled.states[0]?.raw, 'not-a-real-play-status');
    assert.equal(polled.states[0]?.internal, 'unknown');
    assert.equal(polled.states[0]?.launchKit, false);
    assert.deepEqual(clock.sleeps, []);
    assert.equal(JSON.stringify(polled).includes('BEGIN PRIVATE KEY'), false);
  });
});

function fakeClock(): Clock & { sleeps: number[] } {
  let now = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => now,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    },
  };
}

function versionResponse(state: string): HttpResponse {
  return {
    status: 200,
    body: JSON.stringify({ data: { attributes: { appVersionState: state } } }),
    headers: {},
  };
}

function saveMonitorPacket(stores: Array<'apple' | 'google'>): PacketManifest {
  const draft = {
    id: '',
    schemaVersion: 'agentship.packet.v1',
    revision: 1,
    createdAt: '2026-10-20T00:00:00.000Z',
    snapshotVersion: '2026-10-18.1',
    toolVersion: 'test',
    renderer: { sharp: '0', satori: '0', resvg: '0' },
    project: {
      identity: {
        version: '1.4.0',
        displayName: 'Harbor',
        ios: { bundleId: 'com.example.harbor' },
        android: { applicationId: 'com.example.harbor' },
      },
    },
    stores,
    locales: ['en-US'],
    tokensHash: 'abc',
    metadata: {},
    assets: [],
    privacy: {
      practices: [],
      appleSheet: {},
      playCsv: '# importable: no\n',
      confirmed: true,
      filing: 'checklist',
    },
    preflight: [],
    acknowledgedWarningIds: [],
    requiresLogin: false,
    submittable: true,
    stage: 'sealed',
    consoleChecklist: [],
  } as PacketManifest;
  const manifest = { ...draft, id: hashManifest(draft) };
  savePacket('monitor', manifest);
  const dir = packetDir(manifest.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function installAppleKey(dir: string): string {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const keyPath = path.join(dir, 'AuthKey.p8');
  writeFileSync(keyPath, pem);
  process.env.AGENTSHIP_APPLE_KEY_ID = 'KEYID12345';
  process.env.AGENTSHIP_APPLE_ISSUER_ID = 'issuer-12345678';
  process.env.AGENTSHIP_APPLE_KEY_PATH = keyPath;
  resetJwtCache();
  return pem;
}

function installPlayKey(dir: string): void {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const keyPath = path.join(dir, 'play.json');
  writeFileSync(
    keyPath,
    JSON.stringify({
      client_email: 'ship@example.iam.gserviceaccount.com',
      private_key: pem,
      private_key_id: 'play-key-1',
    }),
  );
  process.env.AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH = keyPath;
  resetJwtCache();
}
