import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { appleCredsFromEnv, playCredsFromEnv } from '../src/stores/clients.js';
import {
  configureCredentials,
  credentialGuides,
  credentialStatus,
  credentialsFile,
  removeCredentials,
  storeAccessRequest,
} from '../src/stores/credentials.js';
import { cleanup, useHome } from './helpers.js';

describe('store credentials', () => {
  let home = '';
  const saved: Record<string, string | undefined> = {};
  const keys = [
    'AGENTSHIP_APPLE_KEY_ID',
    'AGENTSHIP_APPLE_ISSUER_ID',
    'AGENTSHIP_APPLE_KEY_PATH',
    'AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH',
  ];

  beforeEach(async () => {
    home = await useHome();
    for (const key of keys) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(async () => {
    for (const key of keys) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
    await cleanup(home);
  });

  function appleKey(): string {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const file = path.join(home, 'AuthKey_ABC123DEFG.p8');
    writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
    return file;
  }

  function serviceAccount(): string {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const file = path.join(home, 'publisher.json');
    writeFileSync(
      file,
      JSON.stringify({
        type: 'service_account',
        client_email: 'agentship@demo.iam.gserviceaccount.com',
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      }),
    );
    return file;
  }

  it('asks for both keys when none are configured, with steps for each store', () => {
    const request = storeAccessRequest(['apple', 'google']);
    assert.ok(request.ask);
    assert.match(request.ask ?? '', /Optional/);
    assert.match(request.ask ?? '', /configure_store_credentials/);
    assert.deepEqual(
      request.guides.map((guide) => guide.store),
      ['apple', 'google'],
    );
    const [apple, google] = credentialGuides();
    assert.ok((apple?.steps.length ?? 0) >= 5);
    assert.ok(apple?.steps.some((step) => /Users and Access/.test(step)));
    assert.ok(apple?.steps.some((step) => /\.p8/.test(step)));
    assert.ok(google?.steps.some((step) => /Google Play Android Developer API/.test(step)));
    assert.ok(google?.steps.some((step) => /Invite new users/.test(step)));
  });

  it('validates offline, saves paths only with mode 0600, and stops asking once configured', () => {
    const keyPath = appleKey();
    const serviceAccountPath = serviceAccount();
    const result = configureCredentials({
      apple: { keyId: 'ABC123DEFG', issuerId: '57246542-96fe-1a63-e053-0824d011072a', keyPath },
      google: { serviceAccountPath },
    });
    assert.deepEqual(result.saved, ['apple', 'google']);
    const stored = readFileSync(credentialsFile(), 'utf8');
    assert.equal(stored.includes('PRIVATE KEY'), false);
    assert.match(stored, /AuthKey_ABC123DEFG\.p8/);
    if (process.platform !== 'win32') {
      assert.equal(statSync(credentialsFile()).mode & 0o777, 0o600);
    }
    assert.equal(credentialStatus('apple').state, 'configured');
    assert.equal(credentialStatus('google').identity, 'agentship@demo.iam.gserviceaccount.com');
    assert.equal(storeAccessRequest(['apple', 'google']).ask, undefined);
    assert.equal(appleCredsFromEnv()?.keyId, 'ABC123DEFG');
    assert.equal(playCredsFromEnv()?.serviceAccountPath, serviceAccountPath);

    removeCredentials(['apple']);
    assert.equal(credentialStatus('apple').state, 'missing');
    assert.match(storeAccessRequest(['apple', 'google']).ask ?? '', /App Store Connect/);
  });

  it('rejects bad values without saving them', () => {
    const bogus = path.join(home, 'not-a-key.p8');
    writeFileSync(bogus, 'hello');
    const result = configureCredentials({
      apple: { keyId: 'short', issuerId: 'nope', keyPath: bogus },
      google: { serviceAccountPath: path.join(home, 'missing.json') },
    });
    assert.deepEqual(result.saved, []);
    const apple = result.statuses.find((status) => status.store === 'apple');
    assert.equal(apple?.state, 'invalid');
    assert.equal(apple?.problems.length, 3);
    assert.equal(credentialStatus('apple').state, 'missing');
    assert.equal(credentialStatus('google').state, 'missing');
  });

  it('lets environment variables win over the stored file', () => {
    const keyPath = appleKey();
    configureCredentials({
      apple: { keyId: 'ABC123DEFG', issuerId: '57246542-96fe-1a63-e053-0824d011072a', keyPath },
    });
    process.env.AGENTSHIP_APPLE_KEY_ID = 'ZZZ999YYYX';
    process.env.AGENTSHIP_APPLE_ISSUER_ID = '57246542-96fe-1a63-e053-0824d011072a';
    process.env.AGENTSHIP_APPLE_KEY_PATH = keyPath;
    const status = credentialStatus('apple');
    assert.equal(status.source, 'env');
    assert.equal(status.identity, 'ZZZ999YYYX');
  });
});
