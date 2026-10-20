import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { type PacketManifest, type Store, sha256 } from '../domain.js';
import { fetchHttpClient } from './http.js';
import { exchangePlayToken, signAppleJwt, signPlayAssertion } from './jwt.js';

export type StoreRequest = {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT';
  url: string;
  note: string;
};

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

export function planFor(manifest: PacketManifest, store: Store): StorePlan {
  const bundle = readIdentity(manifest, 'bundleId');
  const applicationId = readIdentity(manifest, 'applicationId');
  if (store === 'apple') {
    return {
      store,
      credentials: appleCredsFromEnv() ? 'present' : 'missing',
      executed: [],
      notExecuted: ['version update', 'screenshot upload', 'review submission'],
      requests: [
        {
          method: 'GET',
          url: `https://api.appstoreconnect.apple.com/v1/apps?filter[bundleId]=${encodeURIComponent(bundle)}`,
          note: 'Read the existing app record. Creating the record stays manual until POST /v1/apps is verified.',
        },
        {
          method: 'PATCH',
          url: 'https://api.appstoreconnect.apple.com/v1/appStoreVersionLocalizations/{id}',
          note: 'Would write the localized fields in this packet. Not sent on a dry-run.',
        },
      ],
    };
  }
  return {
    store,
    credentials: playCredsFromEnv() ? 'present' : 'missing',
    executed: [],
    notExecuted: ['edit commit', 'image upload', 'data safety POST'],
    requests: [
      {
        method: 'POST',
        url: `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(applicationId)}/edits`,
        note: 'Opens an edit. The first binary must already exist in the console.',
      },
      {
        method: 'PUT',
        url: `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(applicationId)}/edits/{editId}/listings/{locale}`,
        note: 'Would write title, short description, and full description. Not sent on a dry-run.',
      },
      {
        method: 'POST',
        url: `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${encodeURIComponent(applicationId)}/edits/{editId}/listings/{locale}/{imageType}`,
        note: 'imageType is phoneScreenshots, featureGraphic, or icon. Confirmed on the Android Publisher edits.images reference. Not sent on a dry-run.',
      },
    ],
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
      body: '{}',
    },
  );
  return { status: response.status, body: await response.text() };
}

function readIdentity(manifest: PacketManifest, field: 'bundleId' | 'applicationId'): string {
  const identity = manifest.project.identity as
    | { ios?: { bundleId?: string }; android?: { applicationId?: string } }
    | undefined;
  if (field === 'bundleId') {
    return identity?.ios?.bundleId ?? '';
  }
  return identity?.android?.applicationId ?? '';
}

export function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}
