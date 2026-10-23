import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp as mkdtempAsync } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadPacket, saveAttempt, savePacket, saveSubmitStep } from '../src/db.js';
import { hashManifest, type PacketManifest, sha256 } from '../src/domain.js';
import { packetDir } from '../src/home.js';
import {
  detectProject,
  runBuildMetadata,
  runMapDifferences,
  runMonitor,
  runOpenReview,
  runRenderFeature,
  runRenderScreenshots,
  runRescue,
  runSeal,
  runSubmit,
} from '../src/pipeline.js';
import { packetContentHash, recordReviewDecision } from '../src/review/decision.js';
import type { HttpClient, HttpRequest, HttpResponse } from '../src/stores/http.js';
import { resetJwtCache, signAppleJwt, signPlayAssertion } from '../src/stores/jwt.js';
import { dryRunRequests } from '../src/stores/payloads.js';
import { mapPlayReleaseStatus } from '../src/stores/poll.js';
import { liveRequestDocument, liveRequestHash } from '../src/stores/reconcile.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

describe('store JWT', () => {
  it('signs an Apple ES256 token with the documented claims', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agentship-key-'));
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const keyPath = path.join(dir, 'AuthKey.p8');
    writeFileSync(keyPath, pem);
    resetJwtCache();
    const token = signAppleJwt(
      { keyId: 'KEYID12345', issuerId: 'issuer-12345678', keyPath },
      () => 1_700_000_000_000,
    );
    const [encodedHeader, encodedPayload, encodedSignature] = token.split('.');
    assert.equal(token.split('.').length, 3);
    const header = JSON.parse(Buffer.from(encodedHeader ?? '', 'base64url').toString()) as Record<
      string,
      string
    >;
    const payload = JSON.parse(Buffer.from(encodedPayload ?? '', 'base64url').toString()) as Record<
      string,
      unknown
    >;
    assert.equal(header.alg, 'ES256');
    assert.equal(header.kid, 'KEYID12345');
    assert.equal(header.typ, 'JWT');
    assert.equal(payload.iss, 'issuer-12345678');
    assert.equal(payload.aud, 'appstoreconnect-v1');
    assert.equal(payload.iat, 1_700_000_000);
    assert.equal(payload.exp, 1_700_000_000 + 19 * 60);
    assert.equal('sub' in payload, false);
    assert.equal(token.includes('BEGIN PRIVATE KEY'), false);
    assert.equal(
      verify(
        'sha256',
        Buffer.from(`${encodedHeader}.${encodedPayload}`),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(encodedSignature ?? '', 'base64url'),
      ),
      true,
    );
  });

  it('signs a Play RS256 assertion and omits the private key', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agentship-key-'));
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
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
    resetJwtCache();
    const token = signPlayAssertion(keyPath, () => 1_700_000_000_000);
    const [encodedHeader, encodedPayload, encodedSignature] = token.split('.');
    const header = JSON.parse(Buffer.from(encodedHeader ?? '', 'base64url').toString()) as Record<
      string,
      string
    >;
    const payload = JSON.parse(Buffer.from(encodedPayload ?? '', 'base64url').toString()) as Record<
      string,
      unknown
    >;
    assert.equal(header.alg, 'RS256');
    assert.equal(header.typ, 'JWT');
    assert.equal(header.kid, 'play-key-1');
    assert.equal(payload.iss, 'ship@example.iam.gserviceaccount.com');
    assert.equal(payload.scope, 'https://www.googleapis.com/auth/androidpublisher');
    assert.equal(payload.aud, 'https://oauth2.googleapis.com/token');
    assert.equal(payload.iat, 1_700_000_000);
    assert.equal(payload.exp, 1_700_000_000 + 3600);
    assert.equal('sub' in payload, false);
    assert.equal(token.includes(pem), false);
    assert.equal(token.includes('BEGIN PRIVATE KEY'), false);
    assert.equal(
      verify(
        'sha256',
        Buffer.from(`${encodedHeader}.${encodedPayload}`),
        publicKey,
        Buffer.from(encodedSignature ?? '', 'base64url'),
      ),
      true,
    );
  });
});

describe('submit gate', () => {
  let home = '';
  const dirs: string[] = [];

  beforeEach(async () => {
    home = await useHome();
    dirs.push(home);
    resetJwtCache();
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('does not call a store without approval, on a hash mismatch, or without credentials', async () => {
    const manifest = saveReadyPacket();
    const http = throwingHttp();
    const denied = await runSubmit({
      packetId: manifest.id,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    assert.equal(denied.results[0]?.status, 'needs_human');
    assert.deepEqual(denied.results[0]?.executed, []);
    assert.match(denied.results[0]?.manualSteps[0]?.title ?? '', /review.approval.missing/);

    recordReviewDecision(manifest, { decision: 'approved', packetHash: 'f'.repeat(64) });
    installAppleKey(home);
    const mismatch = await runSubmit({
      packetId: manifest.id,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    assert.equal(mismatch.results[0]?.status, 'needs_human');
    assert.deepEqual(mismatch.results[0]?.executed, []);
    assert.equal(mismatch.results[0]?.manualSteps[0]?.title, 'review.approval.mismatch');

    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    delete process.env.AGENTSHIP_APPLE_KEY_ID;
    delete process.env.AGENTSHIP_APPLE_ISSUER_ID;
    delete process.env.AGENTSHIP_APPLE_KEY_PATH;
    const missing = await runSubmit({
      packetId: manifest.id,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    assert.equal(missing.results[0]?.status, 'needs_human');
    assert.equal(missing.results[0]?.credentials, 'missing');
    assert.deepEqual(missing.results[0]?.executed, []);

    installAppleKey(home);
    const dry = await runSubmit({
      packetId: manifest.id,
      stores: ['apple'],
      dryRun: true,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    assert.equal(dry.results[0]?.status, 'sealed');
    assert.deepEqual(dry.results[0]?.executed, []);
  });

  it('redacts key material from a store error', async () => {
    const manifest = saveReadyPacket();
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    const pem = installAppleKey(home);
    const http: HttpClient = async () => ({
      status: 401,
      body: `unauthorized ${pem}`,
      headers: {},
    });
    const result = await runSubmit({
      packetId: manifest.id,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    const encoded = JSON.stringify(result);
    assert.equal(encoded.includes('BEGIN PRIVATE KEY'), false);
    assert.equal(encoded.includes(pem), false);
    assert.equal(result.results[0]?.status, 'needs_human');
    assert.equal(result.results[0]?.manualSteps[0]?.title, 'store.auth');
  });
});

describe('live store submit', () => {
  let home = '';
  let packetId = '';
  const dirs: string[] = [];

  beforeEach(async () => {
    home = await useHome();
    dirs.push(home);
    resetJwtCache();
    packetId = await sealHarbor(dirs);
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('submits an Apple version once and resumes a failed screenshot without a second version', async () => {
    const manifest = (await import('../src/db.js')).loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    apple.failPuts = 1;
    const failed = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(failed.results[0]?.status, 'failed_retryable');
    assert.equal(apple.versionPosts, 1);
    assert.equal(
      failed.results[0]?.executed.some((step) => step.operation === 'apple.ensure_version'),
      true,
    );

    apple.failPuts = 0;
    const resumed = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(resumed.results[0]?.status, 'submitted');
    assert.equal(apple.versionPosts, 1);
    assert.equal(apple.screenshotPosts, 3);
    assert.equal(
      [...apple.screenshots.values()].filter((shot) => shot.state === 'COMPLETE').length,
      2,
    );
    assert.equal(apple.reviewPosts, 1);
    const executed = resumed.results[0]?.executed ?? [];
    const review = executed.find((step) => step.operation === 'apple.review_submit');
    assert.equal(review?.resourceId, 'sub-1');
    assert.match(review?.at ?? '', /T/);
    assert.equal(review?.store, 'apple');
    assert.match(
      resumed.results[0]?.manualSteps.map((step) => step.title).join(' ') ?? '',
      /privacy.answers.checklist/,
    );
    const beforeFlag = resumed.results[0]?.manualSteps.find(
      (step) => step.title === 'privacy.answers.checklist',
    );
    assert.ok(beforeFlag);
    assert.equal(beforeFlag.detail.includes('did not read the label back'), false);
    assert.equal(JSON.stringify(resumed).includes('BEGIN PRIVATE KEY'), false);

    apple.versionState = 'IN_REVIEW';
    const monitored = await runMonitor(packetId, { http: apple.http });
    assert.equal(monitored.states.find((state) => state.store === 'apple')?.internal, 'in_review');
    assert.equal(monitored.states.find((state) => state.store === 'apple')?.raw, 'IN_REVIEW');

    const rescued = await runRescue({
      packetId,
      store: 'apple',
      rawText: 'METADATA_REJECTED Please shorten the description.',
      confirmCopy: true,
      confirmPrivacy: true,
    });
    assert.ok(rescued.packetId);
    assert.equal(
      rescued.priorSubmission?.executed.some((step) => step.operation === 'apple.ensure_version'),
      true,
    );
  });

  it('commits a Play edit once and resumes image uploads without a second edit', async () => {
    const manifest = (await import('../src/db.js')).loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installPlayKey(home);
    const play = playMock();
    play.failImages = 1;
    const failed = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playVersionCode: 12,
      http: play.http,
    });
    assert.equal(failed.results[0]?.status, 'failed_retryable');
    assert.equal(play.editInserts, 1);

    play.failImages = 0;
    const resumed = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playVersionCode: 12,
      http: play.http,
    });
    assert.equal(resumed.results[0]?.status, 'needs_human');
    assert.equal(play.editInserts, 1);
    assert.equal(play.commits, 1);
    assert.equal(play.images.get('en-US:phoneScreenshots')?.length, 2);
    assert.equal(play.images.get('en-US:icon')?.length, 1);
    assert.equal(play.images.get('en-US:featureGraphic')?.length, 1);
    assert.equal(play.trackUpdates, 1);
    const commit = resumed.results[0]?.executed.find((step) => step.operation === 'google.commit');
    assert.ok(commit?.resourceId);
    assert.equal(commit?.store, 'google');
    assert.match(
      resumed.results[0]?.manualSteps.map((step) => step.title).join(' ') ?? '',
      /privacy.data_safety/,
    );
    const calls = JSON.stringify(play.calls);
    assert.equal(calls.includes('BEGIN PRIVATE KEY'), false);
    assert.equal(calls.includes('grant_type='), true);
    assert.equal(calls.includes('assertion='), true);

    const monitored = await runMonitor(packetId, { http: play.http });
    assert.equal(monitored.states.find((state) => state.store === 'google')?.internal, 'submitted');
    assert.equal(monitored.states.find((state) => state.store === 'google')?.raw, 'draft');
    assert.equal(play.editInserts, 2);
    assert.ok(play.deletes >= 1);

    const filed = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playVersionCode: 12,
      playDataSafetyFiled: true,
      http: play.http,
    });
    assert.equal(filed.results[0]?.status, 'submitted');
    assert.equal(
      play.calls.some((call) => call.includes('/dataSafety')),
      false,
    );
  });

  it('posts Apple review contact and username and does not transmit the demo password', async () => {
    const password = 'harbor-demo-secret-9f3a';
    const id = await sealHarbor(dirs, {
      requiresLogin: true,
      reviewContact: {
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155550100',
        notes: 'Use the shared list.',
      },
      demoAccount: { username: 'harbor.reviewer', password },
    });
    const manifest = (await import('../src/db.js')).loadPacket(id)?.manifest;
    assert.ok(manifest);
    const contactFile = readFileSync(path.join(packetDir(id), 'review-contact.json'), 'utf8');
    assert.match(contactFile, /\[redacted\]/);
    assert.equal(contactFile.includes(password), false);
    assert.equal(JSON.stringify(manifest).includes(password), false);
    const review = runOpenReview(id);
    const html = readFileSync(review.path, 'utf8');
    assert.match(html, /review\.demo_password\.paste/);
    assert.match(html, /Paste the demo password/);
    assert.equal(html.includes(password), false);

    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    const result = await runSubmit({
      packetId: id,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(result.results[0]?.status, 'submitted');
    const detail = apple.bodies.find((body) => body.includes('appStoreReviewDetails'));
    assert.ok(detail);
    assert.match(detail, /Ada/);
    assert.match(detail, /Lovelace/);
    assert.match(detail, /ada@example.com/);
    assert.match(detail, /\+14155550100/);
    assert.match(detail, /harbor\.reviewer/);
    assert.match(detail, /Use the shared list/);
    assert.equal(detail.includes('demoAccountPassword'), false);
    assert.equal(detail.includes(password), false);
    assert.equal(apple.bodies.join('\n').includes(password), false);
    assert.equal(JSON.stringify(result).includes(password), false);
    assert.match(
      result.results[0]?.manualSteps.map((step) => step.title).join(' ') ?? '',
      /review\.demo_password\.paste/,
    );
  });

  it('records an Apple privacy attestation and still does not write the label', async () => {
    const id = await sealHarbor(dirs, { privacyAnswersEntered: true });
    const manifest = (await import('../src/db.js')).loadPacket(id)?.manifest;
    assert.ok(manifest);
    assert.equal(manifest.privacy.appleAttestation?.entered, true);
    assert.match(manifest.privacy.appleAttestation?.at ?? '', /^\d{4}-\d{2}-\d{2}T/);
    assert.match(JSON.stringify(manifest), /attestation/);
    const copy = readFileSync(path.join(packetDir(id), 'copy-sheet.md'), 'utf8');
    assert.match(copy, /attestation/);
    assert.match(copy, /did not read the label back/);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    const urls: string[] = [];
    const http: HttpClient = async (request) => {
      urls.push(`${request.method} ${request.url}`);
      return apple.http(request);
    };
    const result = await runSubmit({
      packetId: id,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http,
    });
    assert.equal(result.results[0]?.status, 'submitted');
    const checklist = result.results[0]?.manualSteps.find(
      (step) => step.title === 'privacy.answers.checklist',
    );
    assert.ok(checklist);
    assert.match(checklist.detail, /did not read the label back/);
    assert.equal(
      urls.some((url) => /appPrivacy|privacyNutrition|privacyDetails|\/privacy/i.test(url)),
      false,
    );
  });

  it('stops at submit.build_missing when Apple returns no VALID build', async () => {
    const manifest = (await import('../src/db.js')).loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    apple.builds = 'none';
    const result = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(result.results[0]?.status, 'needs_human');
    assert.match(
      result.results[0]?.manualSteps.map((step) => step.title).join(' ') ?? '',
      /submit\.build_missing/,
    );
    assert.equal(apple.reviewPosts, 0);
    assert.equal(
      apple.bodies.some((body) => body.includes('reviewSubmissions')),
      false,
    );
  });

  it('does not create a second Apple version or review submission after success', async () => {
    const manifest = (await import('../src/db.js')).loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    const first = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(first.results[0]?.status, 'submitted');
    assert.equal(apple.versionPosts, 1);
    assert.equal(apple.reviewPosts, 1);
    const second = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(second.results[0]?.status, 'submitted');
    assert.equal(apple.versionPosts, 1);
    assert.equal(apple.reviewPosts, 1);
  });

  it('adopts an in-flight Apple version when the remote body matches requestHash', async () => {
    const manifest = loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    apple.seedVersion = true;
    const document = liveRequestDocument(manifest, 'apple');
    apple.localizations = document.entries.map((entry) => ({
      type: 'appStoreVersionLocalizations',
      id: `loc-${entry.locale}`,
      attributes: {
        locale: entry.locale,
        description: entry.description,
        keywords: entry.keywords,
        promotionalText: entry.promotionalText,
        whatsNew: entry.whatsNew,
        supportUrl: entry.supportUrl,
        marketingUrl: entry.marketingUrl,
      },
    }));
    apple.appInfoLocalizations = document.entries.map((entry) => ({
      type: 'appInfoLocalizations',
      id: `ainfo-${entry.locale}`,
      attributes: {
        locale: entry.locale,
        name: entry.name,
        subtitle: entry.subtitle,
        privacyPolicyUrl: entry.privacyPolicyUrl,
      },
    }));
    saveAttempt({
      key: `${packetId}:apple`,
      packetId,
      store: 'apple',
      dryRun: false,
      status: 'submitting',
      requestHash: liveRequestHash(manifest, 'apple'),
      remoteIds: {},
    });
    const adopted = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(adopted.results[0]?.status, 'submitted');
    assert.equal(apple.versionPosts, 0);
    assert.equal(apple.reviewPosts, 1);
  });

  it('stops with submit.drift when an in-flight Apple version body does not match', async () => {
    const manifest = loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    apple.seedVersion = true;
    apple.localizations = [
      {
        type: 'appStoreVersionLocalizations',
        id: 'loc-other',
        attributes: { locale: 'en-US', description: 'A different listing' },
      },
    ];
    saveAttempt({
      key: `${packetId}:apple`,
      packetId,
      store: 'apple',
      dryRun: false,
      status: 'submitting',
      requestHash: liveRequestHash(manifest, 'apple'),
      remoteIds: {},
    });
    const drifted = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: apple.http,
    });
    assert.equal(drifted.results[0]?.status, 'needs_human');
    assert.equal(
      drifted.results[0]?.manualSteps.some((step) => step.title === 'submit.drift'),
      true,
    );
    assert.equal(apple.versionPosts, 0);
    assert.equal(apple.reviewPosts, 0);
  });

  it('adopts an in-flight Play edit when the listing body matches requestHash', async () => {
    const manifest = loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installPlayKey(home);
    saveSubmitStep({
      packetId,
      store: 'google',
      operation: 'google.edit',
      resourceId: 'edit-1',
    });
    saveAttempt({
      key: `${packetId}:google`,
      packetId,
      store: 'google',
      dryRun: false,
      status: 'submitting',
      requestHash: liveRequestHash(manifest, 'google'),
      remoteIds: {},
    });
    const play = playMock();
    const document = liveRequestDocument(manifest, 'google');
    play.listings = document.entries.map((entry) => ({
      language: entry.locale,
      title: entry.title,
      fullDescription: entry.fullDescription,
      shortDescription: entry.shortDescription,
    }));
    const adopted = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: play.http,
    });
    assert.equal(play.editInserts, 0);
    assert.equal(play.commits, 1);
    assert.equal(adopted.results[0]?.status, 'needs_human');
    assert.equal(
      adopted.results[0]?.manualSteps.some((step) => step.title === 'privacy.data_safety'),
      true,
    );
  });

  it('stops with submit.drift when an in-flight Play edit body does not match', async () => {
    const manifest = loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installPlayKey(home);
    saveSubmitStep({
      packetId,
      store: 'google',
      operation: 'google.edit',
      resourceId: 'edit-1',
    });
    saveAttempt({
      key: `${packetId}:google`,
      packetId,
      store: 'google',
      dryRun: false,
      status: 'submitting',
      requestHash: liveRequestHash(manifest, 'google'),
      remoteIds: {},
    });
    const play = playMock();
    play.listings = [{ language: 'en-US', title: 'Not the packet' }];
    const drifted = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: play.http,
    });
    assert.equal(play.editInserts, 0);
    assert.equal(play.commits, 0);
    assert.equal(drifted.results[0]?.status, 'needs_human');
    assert.equal(
      drifted.results[0]?.manualSteps.some((step) => step.title === 'submit.drift'),
      true,
    );
  });

  it('deletes a reopened Play edit when the listing hash drifted', async () => {
    const manifest = (await import('../src/db.js')).loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installPlayKey(home);
    const play = playMock();
    play.failImages = 1;
    const failed = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playVersionCode: 12,
      http: play.http,
    });
    assert.equal(failed.results[0]?.status, 'failed_retryable');
    assert.equal(play.editInserts, 1);
    assert.equal(play.commits, 0);

    play.failImages = 0;
    play.editMissing = true;
    play.listings = [{ language: 'fr-FR', title: 'Autre' }];
    const drifted = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playVersionCode: 12,
      http: play.http,
    });
    assert.equal(drifted.results[0]?.status, 'needs_human');
    assert.equal(drifted.results[0]?.manualSteps[0]?.title, 'submit.drift');
    assert.ok(play.deletes >= 1);
    assert.equal(play.commits, 0);
  });

  it('uploads an app bundle the user already built', async () => {
    const manifest = loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installPlayKey(home);
    const bundle = path.join(home, 'already-built.aab');
    const bytes = Buffer.from('prebuilt-bundle-bytes');
    writeFileSync(bundle, bytes);
    const play = playMock();
    const uploaded = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playBundlePath: bundle,
      http: play.http,
    });
    assert.equal(play.bundlePosts, 1);
    assert.equal(Buffer.compare(Buffer.from(play.bundleBody), bytes), 0);
    assert.equal(uploaded.results[0]?.status, 'needs_human');
    assert.equal(
      uploaded.results[0]?.manualSteps.some((step) => step.title === 'privacy.data_safety'),
      true,
    );
    const again = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playBundlePath: bundle,
      http: play.http,
    });
    assert.equal(play.bundlePosts, 1);
    assert.equal(again.results[0]?.status, 'needs_human');
  });

  it('posts an importable Play Data safety CSV once and does not invent question ids', async () => {
    const id = await sealHarbor(dirs, {
      practices: [
        {
          dataTypeId: 'name',
          collected: true,
          shared: false,
          linkedToUser: true,
          usedForTracking: false,
          optional: false,
          ephemeral: false,
          purposes: ['app_functionality'],
        },
      ],
    });
    const manifest = (await import('../src/db.js')).loadPacket(id)?.manifest;
    assert.ok(manifest);
    assert.match(manifest.privacy.playCsv, /# importable: yes/);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installPlayKey(home);
    const play = playMock();
    const posted = await runSubmit({
      packetId: id,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: play.http,
    });
    assert.equal(posted.results[0]?.status, 'submitted');
    assert.equal(play.dataSafetyPosts, 1);
    const call = play.calls.find((entry) => entry.includes('/dataSafety'));
    assert.ok(call);
    const bodyStart = call.indexOf('{');
    const parsed = JSON.parse(call.slice(bodyStart)) as { safetyLabels?: string };
    assert.deepEqual(Object.keys(parsed), ['safetyLabels']);
    const labels = parsed.safetyLabels ?? '';
    assert.match(labels, /PSL_NAME/);
    const map = (await import('../src/snapshot.js')).loadSnapshot().data_type_map;
    assert.ok(map);
    const allowed = new Set<string>();
    const visit = (value: unknown): void => {
      if (typeof value === 'string') {
        for (const token of value.match(/[A-Z][A-Z0-9_]+/g) ?? []) {
          allowed.add(token);
        }
        return;
      }
      if (value && typeof value === 'object') {
        for (const item of Object.values(value)) {
          visit(item);
        }
      }
    };
    visit(map.play_sample);
    for (const row of map.rows) {
      if (row.google?.question_id) {
        allowed.add(row.google.question_id);
      }
      if (row.google?.category_question_id) {
        allowed.add(row.google.category_question_id);
      }
    }
    for (const token of labels.match(/PSL_[A-Z0-9_]+/g) ?? []) {
      assert.equal(allowed.has(token), true, token);
    }
    const again = await runSubmit({
      packetId: id,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: play.http,
    });
    assert.equal(again.results[0]?.status, 'submitted');
    assert.equal(play.dataSafetyPosts, 1);
  });
});

describe('dry-run payload equality', () => {
  let home = '';
  const dirs: string[] = [];

  beforeEach(async () => {
    home = await useHome();
    dirs.push(home);
    resetJwtCache();
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('matches live JSON bodies and binary hashes after store-assigned ids are filled in', async () => {
    const packetId = await sealHarbor(dirs, {
      demoAccount: { username: 'ada', password: 'harbor-demo-secret-9f3a' },
      practices: [
        {
          dataTypeId: 'name',
          collected: true,
          shared: false,
          linkedToUser: true,
          usedForTracking: false,
          optional: false,
          ephemeral: false,
          purposes: ['app_functionality'],
        },
      ],
    });
    const manifest = loadPacket(packetId)?.manifest;
    assert.ok(manifest);
    recordReviewDecision(manifest, {
      decision: 'approved',
      packetHash: packetContentHash(manifest),
    });
    installAppleKey(home);
    const apple = appleMock();
    const appleSeen = captureBodies(apple.http);
    const appleResult = await runSubmit({
      packetId,
      stores: ['apple'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      http: appleSeen.http,
    });
    assert.equal(appleResult.results[0]?.status, 'submitted');
    assertSamePayloads(manifest, 'apple', { release: 'manual' }, appleSeen.calls);

    installPlayKey(home);
    const bundle = path.join(home, 'already-built.aab');
    const bundleBytes = Buffer.from('prebuilt-bundle-bytes');
    writeFileSync(bundle, bundleBytes);
    const play = playMock();
    const playSeen = captureBodies(play.http);
    const playResult = await runSubmit({
      packetId,
      stores: ['google'],
      dryRun: false,
      confirmSubmit: true,
      release: 'manual',
      playVersionCode: 21,
      playTrack: 'production',
      playBundlePath: bundle,
      http: playSeen.http,
    });
    assert.equal(playResult.results[0]?.status, 'submitted');
    assertSamePayloads(
      manifest,
      'google',
      {
        release: 'manual',
        playVersionCode: 21,
        playTrack: 'production',
        playBundlePath: bundle,
      },
      playSeen.calls,
    );
    const encoded = JSON.stringify(appleSeen.calls) + JSON.stringify(playSeen.calls);
    assert.equal(encoded.includes('harbor-demo-secret-9f3a'), false);
    assert.equal(encoded.includes('BEGIN PRIVATE KEY'), false);
  });
});

describe('Play release status', () => {
  it('maps documented track release statuses and leaves other strings unknown', () => {
    assert.equal(mapPlayReleaseStatus('draft'), 'submitted');
    assert.equal(mapPlayReleaseStatus('inProgress'), 'approved');
    assert.equal(mapPlayReleaseStatus('halted'), 'needs_human');
    assert.equal(mapPlayReleaseStatus('completed'), 'released');
    assert.equal(mapPlayReleaseStatus('statusUnspecified'), 'unknown');
    assert.equal(mapPlayReleaseStatus('mystery'), 'unknown');
  });
});

type CapturedCall = { method: string; url: string; body?: string; sha256?: string };

function captureBodies(inner: HttpClient): { http: HttpClient; calls: CapturedCall[] } {
  const calls: CapturedCall[] = [];
  const http: HttpClient = async (request) => {
    if (typeof request.body === 'string') {
      calls.push({ method: request.method, url: request.url, body: request.body });
    } else if (request.body) {
      calls.push({
        method: request.method,
        url: request.url,
        sha256: sha256(Buffer.from(request.body)),
      });
    } else {
      calls.push({ method: request.method, url: request.url });
    }
    return inner(request);
  };
  return { http, calls };
}

function assertSamePayloads(
  manifest: PacketManifest,
  store: 'apple' | 'google',
  options: {
    release: 'manual' | 'automatic';
    playVersionCode?: number;
    playTrack?: string;
    playBundlePath?: string;
  },
  calls: CapturedCall[],
): void {
  const plan = dryRunRequests(manifest, store, options);
  const liveJson = calls.filter(
    (call) => call.body !== undefined && !call.url.includes('oauth2.googleapis.com'),
  );
  const plannedJson = plan.filter((request) => request.body !== undefined);
  assert.equal(liveJson.length, plannedJson.length);
  for (const [index, planned] of plannedJson.entries()) {
    assert.equal(normalizeAssignedIds(liveJson[index]?.body ?? ''), planned.body);
  }
  const liveBinary = calls.filter((call) => call.sha256 !== undefined);
  const plannedBinary = plan.filter((request) => request.bodySha256 !== undefined);
  assert.equal(liveBinary.length, plannedBinary.length);
  for (const [index, planned] of plannedBinary.entries()) {
    assert.equal(liveBinary[index]?.sha256, planned.bodySha256);
  }
}

function normalizeAssignedIds(body: string): string {
  const pairs: Array<[string, string]> = [
    ['ainfo-1', '{appInfoId}'],
    ['app-1', '{appId}'],
    ['info-1', '{appInfoId}'],
    ['ver-1', '{versionId}'],
    ['loc-1', '{localizationId}'],
    ['build-1', '{buildId}'],
    ['sub-1', '{reviewSubmissionId}'],
    ['detail-1', '{reviewDetailId}'],
    ['edit-1', '{editId}'],
  ];
  for (let index = 20; index >= 1; index -= 1) {
    pairs.push([`shot-${index}`, '{screenshotId}'], [`set-${index}`, '{screenshotSetId}']);
  }
  let next = body;
  for (const [from, to] of pairs) {
    next = next.split(from).join(to);
  }
  return next;
}

function throwingHttp(): HttpClient {
  return async () => {
    throw new Error('store was called');
  };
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

function saveReadyPacket(): PacketManifest {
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
    stores: ['apple'],
    locales: ['en-US'],
    tokensHash: 'abc',
    metadata: {
      apple: {
        'en-US': {
          description: 'Harbor keeps a shared list.',
          keywords: 'list,home',
          supportUrl: 'https://example.com/support',
        },
      },
    },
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
  } as PacketManifest;
  const id = hashManifest(draft);
  const manifest = { ...draft, id };
  savePacket('gate', manifest);
  const dir = packetDir(manifest.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

async function sealHarbor(
  dirs: string[],
  extra?: {
    requiresLogin?: boolean;
    reviewContact?: { name: string; email: string; phone: string; notes?: string };
    demoAccount?: { username: string; password: string };
    privacyAnswersEntered?: boolean;
    practices?: Array<{
      dataTypeId: string;
      collected: boolean;
      shared: boolean;
      linkedToUser: boolean;
      usedForTracking: boolean;
      optional: boolean;
      ephemeral: boolean;
      purposes: Array<'app_functionality'>;
    }>;
  },
): Promise<string> {
  const root = await stageFixture('react-native-basic');
  dirs.push(root);
  const captures = await mkdtempAsync(path.join(tmpdir(), 'captures-live-'));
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
  await runBuildMetadata({ projectRoot: root, locales: ['en-US'], stores: ['apple', 'google'] });
  if (extra?.practices) {
    runMapDifferences({ projectRoot: root, practices: extra.practices });
  }
  const sealed = await runSeal({
    projectRoot: root,
    stores: ['apple', 'google'],
    locales: ['en-US'],
    confirmCopy: true,
    confirmPrivacy: true,
    requiresLogin: extra?.requiresLogin ?? false,
    reviewContact: extra?.reviewContact ?? {
      name: 'Ada',
      email: 'ada@example.com',
      phone: '+14155550100',
    },
    demoAccount: extra?.demoAccount,
    privacyAnswersEntered: extra?.privacyAnswersEntered,
    acknowledgeWarningIds: [
      'design.tokens.inferred',
      'apple.icon.unverified_spec',
      'apple.screenshot_class.conflict',
      'privacy.permission.undeclared',
    ],
  });
  if (!sealed.packetId || !sealed.manifest?.submittable) {
    throw new Error(`fixture did not seal: ${sealed.findings.map((item) => item.id).join(',')}`);
  }
  return sealed.packetId;
}

type AppleShot = { id: string; fileName: string; state: string; setId: string };

function appleMock(): {
  http: HttpClient;
  screenshots: Map<string, AppleShot>;
  bodies: string[];
  failPuts: number;
  versionPosts: number;
  screenshotPosts: number;
  reviewPosts: number;
  versionState: string;
  builds: 'valid' | 'none';
  seedVersion: boolean;
  localizations: Array<Record<string, unknown>>;
  appInfoLocalizations: Array<Record<string, unknown>>;
} {
  const screenshots = new Map<string, AppleShot>();
  const sets = new Map<string, string>();
  const state = {
    failPuts: 0,
    versionPosts: 0,
    screenshotPosts: 0,
    reviewPosts: 0,
    versionState: 'PREPARE_FOR_SUBMISSION',
    versionId: '',
    builds: 'valid' as 'valid' | 'none',
    seeded: false,
    localizations: [] as Array<Record<string, unknown>>,
    appInfoLocalizations: [] as Array<Record<string, unknown>>,
  };
  const bodies: string[] = [];
  const http: HttpClient = async (request) => {
    const url = new URL(request.url);
    const pathname = url.pathname;
    if (typeof request.body === 'string') {
      bodies.push(request.body);
    }
    if (url.host !== 'api.appstoreconnect.apple.com') {
      if (state.failPuts > 0) {
        state.failPuts -= 1;
        return json(500, {
          errors: [{ status: '500', code: 'UNEXPECTED_ERROR', detail: 'temporary' }],
        });
      }
      return json(200, {});
    }
    if (request.method === 'GET' && pathname === '/v1/apps') {
      return json(200, {
        data: [{ type: 'apps', id: 'app-1', attributes: { bundleId: 'com.example.harbor' } }],
      });
    }
    if (request.method === 'GET' && pathname === '/v1/apps/app-1/appStoreVersions') {
      return json(200, {
        data: state.versionId ? [versionResource(state.versionId, state.versionState)] : [],
      });
    }
    if (request.method === 'POST' && pathname === '/v1/appStoreVersions') {
      state.versionPosts += 1;
      state.versionId = 'ver-1';
      return json(200, { data: versionResource(state.versionId, state.versionState) });
    }
    if (request.method === 'GET' && pathname === '/v1/appStoreVersions/ver-1') {
      return json(200, { data: versionResource('ver-1', state.versionState) });
    }
    if (request.method === 'PATCH' && pathname === '/v1/appStoreVersions/ver-1') {
      return json(200, { data: versionResource('ver-1', state.versionState) });
    }
    if (request.method === 'GET' && pathname.endsWith('/appStoreVersionLocalizations')) {
      return json(200, { data: state.localizations });
    }
    if (request.method === 'POST' && pathname === '/v1/appStoreVersionLocalizations') {
      return json(200, {
        data: {
          type: 'appStoreVersionLocalizations',
          id: 'loc-1',
          attributes: { locale: 'en-US' },
        },
      });
    }
    if (request.method === 'GET' && pathname === '/v1/apps/app-1/appInfos') {
      return json(200, {
        data: [{ type: 'appInfos', id: 'info-1', attributes: { state: 'PREPARE_FOR_SUBMISSION' } }],
      });
    }
    if (request.method === 'GET' && pathname.endsWith('/appInfoLocalizations')) {
      return json(200, { data: state.appInfoLocalizations });
    }
    if (request.method === 'POST' && pathname === '/v1/appInfoLocalizations') {
      return json(200, { data: { type: 'appInfoLocalizations', id: 'ainfo-1' } });
    }
    if (request.method === 'GET' && pathname.endsWith('/appScreenshotSets')) {
      const display = url.searchParams.get('filter[screenshotDisplayType]');
      const data = [...sets.entries()]
        .filter(([, value]) => !display || value === display)
        .map(([id, value]) => ({
          type: 'appScreenshotSets',
          id,
          attributes: { screenshotDisplayType: value },
        }));
      return json(200, { data });
    }
    if (request.method === 'POST' && pathname === '/v1/appScreenshotSets') {
      const display = bodyAttr(request, 'screenshotDisplayType') ?? 'APP_IPHONE_61';
      const id = `set-${sets.size + 1}`;
      sets.set(id, display);
      return json(200, {
        data: { type: 'appScreenshotSets', id, attributes: { screenshotDisplayType: display } },
      });
    }
    if (request.method === 'GET' && /\/appScreenshotSets\/[^/]+\/appScreenshots$/.test(pathname)) {
      const setId = pathname.split('/')[3] ?? '';
      const data = [...screenshots.values()]
        .filter((shot) => shot.setId === setId)
        .map((shot) => shotResource(shot));
      return json(200, { data });
    }
    if (request.method === 'POST' && pathname === '/v1/appScreenshots') {
      state.screenshotPosts += 1;
      const fileName = bodyAttr(request, 'fileName') ?? `shot-${state.screenshotPosts}.png`;
      const id = `shot-${state.screenshotPosts}`;
      const setId = bodyRel(request, 'appScreenshotSet') ?? 'set-1';
      const shot = { id, fileName, state: 'AWAITING_UPLOAD', setId };
      screenshots.set(fileName, shot);
      return json(200, {
        data: {
          ...shotResource(shot),
          attributes: {
            fileName,
            assetDeliveryState: { state: 'AWAITING_UPLOAD' },
            uploadOperations: [
              {
                method: 'PUT',
                url: 'https://uploads.example.test/shot',
                offset: 0,
                length: bodyNumber(request, 'fileSize') ?? 1,
                requestHeaders: [{ name: 'Content-Type', value: 'image/png' }],
              },
            ],
          },
        },
      });
    }
    if (request.method === 'DELETE' && pathname.startsWith('/v1/appScreenshots/')) {
      const id = pathname.split('/').pop();
      for (const [fileName, shot] of screenshots) {
        if (shot.id === id) {
          screenshots.delete(fileName);
        }
      }
      return json(204, {});
    }
    if (request.method === 'PATCH' && pathname.startsWith('/v1/appScreenshots/')) {
      const id = pathname.split('/').pop();
      for (const shot of screenshots.values()) {
        if (shot.id === id) {
          shot.state = 'COMPLETE';
        }
      }
      return json(200, {
        data: {
          type: 'appScreenshots',
          id,
          attributes: { assetDeliveryState: { state: 'COMPLETE' } },
        },
      });
    }
    if (
      request.method === 'GET' &&
      pathname === '/v1/appStoreVersions/ver-1/appStoreReviewDetail'
    ) {
      return json(404, {
        errors: [{ status: '404', code: 'NOT_FOUND', detail: 'no review detail' }],
      });
    }
    if (request.method === 'POST' && pathname === '/v1/appStoreReviewDetails') {
      return json(200, { data: { type: 'appStoreReviewDetails', id: 'detail-1' } });
    }
    if (request.method === 'PATCH' && pathname.startsWith('/v1/appStoreReviewDetails/')) {
      return json(200, { data: { type: 'appStoreReviewDetails', id: pathname.split('/').pop() } });
    }
    if (request.method === 'GET' && pathname === '/v1/builds') {
      if (state.builds === 'none') {
        return json(200, { data: [] });
      }
      return json(200, {
        data: [
          {
            type: 'builds',
            id: 'build-1',
            attributes: { processingState: 'VALID', uploadedDate: '2026-10-20T00:00:00Z' },
            relationships: {
              preReleaseVersion: { data: { type: 'preReleaseVersions', id: 'prv-1' } },
            },
          },
        ],
        included: [{ type: 'preReleaseVersions', id: 'prv-1', attributes: { version: '1.4.0' } }],
      });
    }
    if (request.method === 'GET' && pathname === '/v1/apps/app-1/reviewSubmissions') {
      return json(200, { data: [] });
    }
    if (request.method === 'POST' && pathname === '/v1/reviewSubmissions') {
      state.reviewPosts += 1;
      return json(200, {
        data: {
          type: 'reviewSubmissions',
          id: 'sub-1',
          attributes: { state: 'READY_FOR_REVIEW', submitted: false },
        },
      });
    }
    if (request.method === 'GET' && pathname.endsWith('/items')) {
      return json(200, { data: [] });
    }
    if (request.method === 'POST' && pathname === '/v1/reviewSubmissionItems') {
      return json(200, { data: { type: 'reviewSubmissionItems', id: 'item-1' } });
    }
    if (request.method === 'PATCH' && pathname === '/v1/reviewSubmissions/sub-1') {
      return json(200, {
        data: {
          type: 'reviewSubmissions',
          id: 'sub-1',
          attributes: { submitted: true, state: 'WAITING_FOR_REVIEW' },
        },
      });
    }
    return json(404, { missing: `${request.method} ${pathname}` });
  };
  return {
    http,
    screenshots,
    bodies,
    get failPuts() {
      return state.failPuts;
    },
    set failPuts(value: number) {
      state.failPuts = value;
    },
    get versionPosts() {
      return state.versionPosts;
    },
    get screenshotPosts() {
      return state.screenshotPosts;
    },
    get reviewPosts() {
      return state.reviewPosts;
    },
    get versionState() {
      return state.versionState;
    },
    set versionState(value: string) {
      state.versionState = value;
    },
    get builds() {
      return state.builds;
    },
    set builds(value: 'valid' | 'none') {
      state.builds = value;
    },
    get seedVersion() {
      return state.seeded;
    },
    set seedVersion(value: boolean) {
      state.seeded = value;
      if (value) {
        state.versionId = 'ver-1';
      }
    },
    get localizations() {
      return state.localizations;
    },
    set localizations(value: Array<Record<string, unknown>>) {
      state.localizations = value;
    },
    get appInfoLocalizations() {
      return state.appInfoLocalizations;
    },
    set appInfoLocalizations(value: Array<Record<string, unknown>>) {
      state.appInfoLocalizations = value;
    },
  };
}

function versionResource(id: string, versionState: string): Record<string, unknown> {
  return {
    type: 'appStoreVersions',
    id,
    attributes: { versionString: '1.4.0', platform: 'IOS', appStoreState: versionState },
  };
}

function shotResource(shot: AppleShot): Record<string, unknown> {
  return {
    type: 'appScreenshots',
    id: shot.id,
    attributes: { fileName: shot.fileName, assetDeliveryState: { state: shot.state } },
  };
}

function playMock(): {
  http: HttpClient;
  calls: string[];
  images: Map<string, string[]>;
  listings: unknown[];
  failImages: number;
  editInserts: number;
  commits: number;
  trackUpdates: number;
  deletes: number;
  editMissing: boolean;
  dataSafetyPosts: number;
  bundlePosts: number;
  bundleBody: Uint8Array;
} {
  const images = new Map<string, string[]>();
  const calls: string[] = [];
  let trackBody: { track: string; releases: unknown[] } = { track: 'production', releases: [] };
  const state = {
    failImages: 0,
    editInserts: 0,
    commits: 0,
    trackUpdates: 0,
    deletes: 0,
    imagePosts: 0,
    dataSafetyPosts: 0,
    bundlePosts: 0,
    bundleBody: new Uint8Array(),
    editMissing: false,
    listings: [] as unknown[],
  };
  const http: HttpClient = async (request) => {
    const url = new URL(request.url);
    calls.push(
      `${request.method} ${url.host}${url.pathname}${typeof request.body === 'string' ? request.body : ''}`,
    );
    if (url.host === 'oauth2.googleapis.com') {
      return json(200, { access_token: 'ya29.test-token', token_type: 'Bearer', expires_in: 3600 });
    }
    const pathname = url.pathname;
    if (request.method === 'POST' && pathname.endsWith('/edits')) {
      state.editInserts += 1;
      return json(200, { id: `edit-${state.editInserts}`, expiryTimeSeconds: '999999999' });
    }
    if (request.method === 'GET' && /\/edits\/edit-\d+$/.test(pathname)) {
      if (state.editMissing) {
        return json(404, { error: { message: 'The edit has been deleted' } });
      }
      return json(200, { id: pathname.split('/').pop(), expiryTimeSeconds: '999999999' });
    }
    if (request.method === 'DELETE' && /\/edits\/edit-\d+$/.test(pathname)) {
      state.deletes += 1;
      return json(200, {});
    }
    if (request.method === 'GET' && pathname.endsWith('/listings')) {
      return json(200, { listings: state.listings });
    }
    if (request.method === 'PUT' && /\/listings\/[^/]+$/.test(pathname)) {
      return json(200, {});
    }
    if (request.method === 'DELETE' && /\/listings\/[^/]+\/[^/]+$/.test(pathname)) {
      images.set(imageKey(pathname), []);
      return json(200, { deleted: [] });
    }
    if (
      request.method === 'POST' &&
      url.host.startsWith('androidpublisher') &&
      /\/listings\/[^/]+\/[^/]+$/.test(pathname)
    ) {
      state.imagePosts += 1;
      if (state.failImages > 0 && state.imagePosts === 2) {
        state.failImages -= 1;
        return json(500, { error: { code: 500, message: 'backend error', status: 'INTERNAL' } });
      }
      const id = `img-${state.imagePosts}`;
      const key = imageKey(pathname);
      const current = images.get(key) ?? [];
      current.push(id);
      images.set(key, current);
      return json(200, { image: { id } });
    }
    if (request.method === 'GET' && pathname.includes('/tracks/')) {
      return json(200, trackBody);
    }
    if (request.method === 'PUT' && pathname.includes('/tracks/')) {
      state.trackUpdates += 1;
      const body = typeof request.body === 'string' ? request.body : '';
      trackBody = body ? (JSON.parse(body) as { track: string; releases: unknown[] }) : trackBody;
      return json(200, trackBody);
    }
    if (request.method === 'POST' && pathname.endsWith(':validate')) {
      return json(200, { id: 'edit-1' });
    }
    if (request.method === 'POST' && pathname.includes(':commit')) {
      state.commits += 1;
      return json(200, { id: 'edit-1' });
    }
    if (request.method === 'POST' && pathname.endsWith('/bundles')) {
      state.bundlePosts += 1;
      state.bundleBody =
        typeof request.body === 'string'
          ? new TextEncoder().encode(request.body)
          : new Uint8Array(request.body ?? []);
      return json(200, { versionCode: 21 });
    }
    if (request.method === 'POST' && pathname.endsWith('/dataSafety')) {
      state.dataSafetyPosts += 1;
      return json(200, {});
    }
    return json(404, { missing: `${request.method} ${pathname}` });
  };
  return {
    http,
    calls,
    images,
    get failImages() {
      return state.failImages;
    },
    set failImages(value: number) {
      state.failImages = value;
    },
    get editInserts() {
      return state.editInserts;
    },
    get commits() {
      return state.commits;
    },
    get trackUpdates() {
      return state.trackUpdates;
    },
    get deletes() {
      return state.deletes;
    },
    get editMissing() {
      return state.editMissing;
    },
    set editMissing(value: boolean) {
      state.editMissing = value;
    },
    get listings() {
      return state.listings;
    },
    set listings(value: unknown[]) {
      state.listings = value;
    },
    get dataSafetyPosts() {
      return state.dataSafetyPosts;
    },
    get bundlePosts() {
      return state.bundlePosts;
    },
    get bundleBody() {
      return state.bundleBody;
    },
  };
}

function imageKey(pathname: string): string {
  const parts = pathname.split('/');
  const imageType = parts.at(-1) ?? '';
  const locale = parts.at(-2) ?? '';
  return `${decodeURIComponent(locale)}:${imageType}`;
}

function json(status: number, body: unknown): HttpResponse {
  return { status, body: JSON.stringify(body), headers: {} };
}

function bodyAttr(request: HttpRequest, name: string): string | undefined {
  const record = bodyData(request);
  const attributes = record?.attributes;
  if (!attributes || typeof attributes !== 'object') {
    return undefined;
  }
  const value = (attributes as Record<string, unknown>)[name];
  return typeof value === 'string' ? value : undefined;
}

function bodyNumber(request: HttpRequest, name: string): number | undefined {
  const record = bodyData(request);
  const attributes = record?.attributes;
  if (!attributes || typeof attributes !== 'object') {
    return undefined;
  }
  const value = (attributes as Record<string, unknown>)[name];
  return typeof value === 'number' ? value : undefined;
}

function bodyRel(request: HttpRequest, name: string): string | undefined {
  const record = bodyData(request);
  const relationships = record?.relationships;
  if (!relationships || typeof relationships !== 'object') {
    return undefined;
  }
  const relationship = (relationships as Record<string, unknown>)[name];
  if (!relationship || typeof relationship !== 'object') {
    return undefined;
  }
  const data = (relationship as { data?: { id?: string } }).data;
  return data?.id;
}

function bodyData(
  request: HttpRequest,
): { attributes?: unknown; relationships?: unknown } | undefined {
  if (typeof request.body !== 'string') {
    return undefined;
  }
  const parsed = JSON.parse(request.body) as {
    data?: { attributes?: unknown; relationships?: unknown };
  };
  return parsed.data;
}
