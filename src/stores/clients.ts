import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { type PacketManifest, type Store, sha256 } from '../domain.js';
import { fetchHttpClient } from './http.js';
import { exchangePlayToken, signAppleJwt, signPlayAssertion } from './jwt.js';
import { type DryRunRequest, dryRunRequests, playEditBody } from './payloads.js';

export type StoreRequest = DryRunRequest;

export type StorePlan = {
  store: Store;
  requests: StoreRequest[];
  credentials: 'present' | 'missing';
  executed: string[];
  notExecuted: string[];
};

export type RawStatus = {
  store: Store;
  raw: string;
  source: 'mock' | 'apple' | 'google' | 'local';
};

export type AppleCreds = { keyId: string; issuerId: string; keyPath: string };
export type PlayCreds = { serviceAccountPath: string };

export function appleCredsFromEnv(): AppleCreds | undefined {
  const keyId = process.env.AGENTSHIP_APPLE_KEY_ID;
  const issuerId = process.env.AGENTSHIP_APPLE_ISSUER_ID;
  const keyPath = process.env.AGENTSHIP_APPLE_KEY_PATH;
  if (!keyId || !issuerId || !keyPath || !existsSync(keyPath)) {
    return undefined;
  }
  return { keyId, issuerId, keyPath };
}

export function playCredsFromEnv(): PlayCreds | undefined {
  const serviceAccountPath = process.env.AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH;
  if (!serviceAccountPath || !existsSync(serviceAccountPath)) {
    return undefined;
  }
  return { serviceAccountPath };
}

export function planFor(
  manifest: PacketManifest,
  store: Store,
  options?: {
    release?: 'manual' | 'automatic';
    playVersionCode?: number;
    playTrack?: string;
    playBundlePath?: string;
  },
): StorePlan {
  const release = options?.release ?? 'manual';
  return {
    store,
    credentials:
      store === 'apple'
        ? appleCredsFromEnv()
          ? 'present'
          : 'missing'
        : playCredsFromEnv()
          ? 'present'
          : 'missing',
    executed: [],
    notExecuted:
      store === 'apple'
        ? ['version update', 'screenshot upload', 'review submission']
        : ['edit commit', 'image upload', 'data safety POST'],
    requests: dryRunRequests(manifest, store, {
      release,
      playVersionCode: options?.playVersionCode,
      playTrack: options?.playTrack,
      playBundlePath: options?.playBundlePath,
    }),
  };
}

export function requestHash(plan: StorePlan): string {
  return sha256(JSON.stringify(plan.requests));
}

export async function readAppleApp(bundleId: string): Promise<{ status: number; body: string }> {
  const creds = appleCredsFromEnv();
  if (!creds) {
    return { status: 0, body: 'credentials missing' };
  }
  const token = await signAppleJwt(creds);
  const response = await fetch(
    `https://api.appstoreconnect.apple.com/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return { status: response.status, body: await response.text() };
}

export async function readPlayEdit(
  applicationId: string,
): Promise<{ status: number; body: string }> {
  const creds = playCredsFromEnv();
  if (!creds) {
    return { status: 0, body: 'credentials missing' };
  }
  const token = signPlayAssertion(creds.serviceAccountPath);
  const access = await exchangePlayToken(token, fetchHttpClient(), []);
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(applicationId)}/edits`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
      body: playEditBody(),
    },
  );
  return { status: response.status, body: await response.text() };
}

export function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}
