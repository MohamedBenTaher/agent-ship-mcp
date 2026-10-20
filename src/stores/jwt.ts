import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  asRecord,
  type HttpClient,
  readJson,
  redactSecrets,
  sendJson,
  stringField,
} from './http.js';

export type AppleKey = { keyId: string; issuerId: string; keyPath: string };

const APPLE_AUDIENCE = 'appstoreconnect-v1';
const APPLE_TTL_SECONDS = 19 * 60;
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const GOOGLE_TTL_SECONDS = 3600;

type AppleCache = { key: string; token: string; exp: number };
type GoogleCache = { key: string; assertion: string; exp: number };

let appleCache: AppleCache | undefined;
let googleCache: GoogleCache | undefined;

export type ServiceAccount = {
  client_email: string;
  private_key: string;
  private_key_id?: string;
};

export function signAppleJwt(creds: AppleKey, now: () => number = Date.now): string {
  const cacheKey = `${creds.keyId}:${creds.issuerId}:${creds.keyPath}`;
  const issuedAt = Math.floor(now() / 1000);
  if (appleCache && appleCache.key === cacheKey && appleCache.exp - issuedAt > 60) {
    return appleCache.token;
  }
  const exp = issuedAt + APPLE_TTL_SECONDS;
  const pem = readFileSync(creds.keyPath, 'utf8');
  const token = signJwt(
    { alg: 'ES256', kid: creds.keyId, typ: 'JWT' },
    { iss: creds.issuerId, iat: issuedAt, exp, aud: APPLE_AUDIENCE },
    pem,
    'ES256',
  );
  appleCache = { key: cacheKey, token, exp };
  return token;
}

export function loadServiceAccount(serviceAccountPath: string): ServiceAccount {
  let parsed: unknown;
  try {
    parsed = readJson(readFileSync(serviceAccountPath, 'utf8'));
  } catch {
    throw new Error('Play service account JSON could not be read');
  }
  const record = asRecord(parsed);
  const clientEmail = record ? stringField(record, 'client_email') : undefined;
  const privateKey = record ? stringField(record, 'private_key') : undefined;
  if (!clientEmail || !privateKey) {
    throw new Error('Play service account JSON is missing client_email or private_key');
  }
  const privateKeyId = stringField(record ?? {}, 'private_key_id');
  return {
    client_email: clientEmail,
    private_key: privateKey,
    ...(privateKeyId ? { private_key_id: privateKeyId } : {}),
  };
}

export function signPlayAssertion(
  serviceAccountPath: string,
  now: () => number = Date.now,
): string {
  const issuedAt = Math.floor(now() / 1000);
  if (googleCache && googleCache.key === serviceAccountPath && googleCache.exp - issuedAt > 60) {
    return googleCache.assertion;
  }
  const account = loadServiceAccount(serviceAccountPath);
  const exp = issuedAt + GOOGLE_TTL_SECONDS;
  const header: Record<string, string> = { alg: 'RS256', typ: 'JWT' };
  if (account.private_key_id) {
    header.kid = account.private_key_id;
  }
  const assertion = signJwt(
    header,
    {
      iss: account.client_email,
      scope: GOOGLE_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: issuedAt,
      exp,
    },
    account.private_key,
    'RS256',
  );
  googleCache = { key: serviceAccountPath, assertion, exp };
  return assertion;
}

export async function exchangePlayToken(
  assertion: string,
  http: HttpClient,
  secrets: string[],
): Promise<string> {
  secrets.push(assertion);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });
  const response = await sendJson(
    http,
    {
      method: 'POST',
      url: GOOGLE_TOKEN_URL,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    secrets,
    'google',
    'google.token',
  );
  const accessToken = stringField(asRecord(response.body) ?? {}, 'access_token');
  if (!accessToken) {
    throw new Error(
      `Play token exchange failed with HTTP ${response.status}: ${redactSecrets(response.text, secrets)}`,
    );
  }
  secrets.push(accessToken);
  return accessToken;
}

export function resetJwtCache(): void {
  appleCache = undefined;
  googleCache = undefined;
}

function signJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  pem: string,
  alg: 'ES256' | 'RS256',
): string {
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const key = createPrivateKey(pem);
  const signature =
    alg === 'ES256'
      ? sign('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' })
      : sign('sha256', Buffer.from(signingInput), key);
  return `${signingInput}.${b64url(signature)}`;
}

function b64url(value: string | Buffer): string {
  const buffer = typeof value === 'string' ? Buffer.from(value) : value;
  return buffer.toString('base64url');
}
