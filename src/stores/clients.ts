import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { importPKCS8, SignJWT } from 'jose';
import { type PacketManifest, type Store, sha256 } from '../domain.js';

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
        note: 'imageType is unverified (snapshot id play_image_type_enum). The file is in the packet; the path segment is not hardcoded as a fact.',
      },
    ],
  };
}

export function requestHash(plan: StorePlan): string {
  return sha256(JSON.stringify(plan.requests));
}

export async function signAppleJwt(creds: AppleCreds): Promise<string> {
  const keyPem = readFileSync(creds.keyPath, 'utf8');
  const key = await importPKCS8(keyPem, 'ES256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ aud: 'appstoreconnect-v1' })
    .setProtectedHeader({ alg: 'ES256', kid: creds.keyId, typ: 'JWT' })
    .setIssuer(creds.issuerId)
    .setIssuedAt(now)
    .setExpirationTime(now + 19 * 60)
    .sign(key);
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
  const token = await signPlayJwt(creds.serviceAccountPath);
  const access = await exchangeGoogleToken(token);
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

async function signPlayJwt(serviceAccountPath: string): Promise<string> {
  const parsed = JSON.parse(readFileSync(serviceAccountPath, 'utf8')) as {
    client_email?: string;
    private_key?: string;
  };
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('Play service account JSON is missing client_email or private_key');
  }
  const key = await importPKCS8(parsed.private_key, 'RS256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ scope: 'https://www.googleapis.com/auth/androidpublisher' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(parsed.client_email)
    .setSubject(parsed.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
}

async function exchangeGoogleToken(signed: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: signed,
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = (await response.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error(`Play token exchange failed with HTTP ${response.status}`);
  }
  return json.access_token;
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
