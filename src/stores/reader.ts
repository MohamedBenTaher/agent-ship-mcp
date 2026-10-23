import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { canonicalize, type Store, sha256 } from '../domain.js';
import { appleCredsFromEnv, playCredsFromEnv } from './clients.js';
import { fetchHttpClient } from './http.js';
import { signAppleJwt } from './jwt.js';

export type ReadIntent = {
  store: Store;
  bundleId?: string;
  applicationId?: string;
};

export type StoreRead =
  | {
      ok: true;
      store: Store;
      source: 'live' | 'recorded';
      raw: string;
      payloadHash: string;
      payload: Record<string, unknown>;
    }
  | {
      ok: false;
      store: Store;
      reason: 'credentials_missing' | 'live_disabled' | 'unavailable';
      detail: string;
    };

export type StoreReader = {
  mode: 'live' | 'recorded';
  read(intent: ReadIntent): Promise<StoreRead>;
};

export function selectStoreReader(env: NodeJS.ProcessEnv = process.env): StoreReader {
  const fixtures = env.AGENTSHIP_STORE_FIXTURES;
  if (fixtures) {
    return recordedReader(path.resolve(fixtures));
  }
  return liveReader(env);
}

let selected: StoreReader | undefined;

export function storeReader(): StoreReader {
  selected ??= selectStoreReader();
  return selected;
}

export function resetStoreReader(): void {
  selected = undefined;
}

function recordedReader(directory: string): StoreReader {
  return {
    mode: 'recorded',
    async read(intent) {
      const file = path.join(directory, `${intent.store}.json`);
      if (!existsSync(file)) {
        return {
          ok: false,
          store: intent.store,
          reason: 'unavailable',
          detail: `No recorded ${intent.store} payload at ${file}. Record one, or read live with AGENTSHIP_ALLOW_LIVE_READ=1.`,
        };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        return {
          ok: false,
          store: intent.store,
          reason: 'unavailable',
          detail: `The recorded ${intent.store} payload at ${file} is not valid JSON.`,
        };
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return {
          ok: false,
          store: intent.store,
          reason: 'unavailable',
          detail: `The recorded ${intent.store} payload must be a JSON object.`,
        };
      }
      const payload = parsed as Record<string, unknown>;
      const raw = typeof payload.raw === 'string' ? payload.raw : '';
      if (!raw) {
        return {
          ok: false,
          store: intent.store,
          reason: 'unavailable',
          detail: `The recorded ${intent.store} payload needs a raw status string.`,
        };
      }
      return {
        ok: true,
        store: intent.store,
        source: 'recorded',
        raw,
        payloadHash: sha256(canonicalize(payload)),
        payload,
      };
    },
  };
}

function liveReader(env: NodeJS.ProcessEnv): StoreReader {
  return {
    mode: 'live',
    async read(intent) {
      if (env.AGENTSHIP_ALLOW_LIVE_READ !== '1') {
        return {
          ok: false,
          store: intent.store,
          reason: 'live_disabled',
          detail:
            'Live store reads are opt-in. Set AGENTSHIP_ALLOW_LIVE_READ=1 and the store credential paths to read state.',
        };
      }
      if (intent.store === 'apple') {
        return readLiveApple(intent.bundleId ?? '');
      }
      return readLivePlay(intent.applicationId ?? '');
    },
  };
}

async function readLiveApple(bundleId: string): Promise<StoreRead> {
  if (!bundleId) {
    return {
      ok: false,
      store: 'apple',
      reason: 'unavailable',
      detail: 'The packet has no iOS bundle id, so no App Store Connect app can be read.',
    };
  }
  const creds = appleCredsFromEnv();
  if (!creds) {
    return {
      ok: false,
      store: 'apple',
      reason: 'credentials_missing',
      detail:
        'Set AGENTSHIP_APPLE_KEY_ID, AGENTSHIP_APPLE_ISSUER_ID, and AGENTSHIP_APPLE_KEY_PATH to read App Store Connect.',
    };
  }
  const http = fetchHttpClient();
  const headers = { Authorization: `Bearer ${signAppleJwt(creds)}` };
  const appResponse = await http({
    method: 'GET',
    url: `https://api.appstoreconnect.apple.com/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`,
    headers,
  });
  if (appResponse.status === 401 || appResponse.status === 403) {
    return {
      ok: false,
      store: 'apple',
      reason: 'credentials_missing',
      detail: `App Store Connect rejected the credential with HTTP ${appResponse.status}.`,
    };
  }
  if (appResponse.status < 200 || appResponse.status >= 300) {
    return {
      ok: false,
      store: 'apple',
      reason: 'unavailable',
      detail: `App Store Connect returned HTTP ${appResponse.status} while reading the app record.`,
    };
  }
  const apps = JSON.parse(appResponse.body) as { data?: Array<{ id?: string }> };
  const appId = apps.data?.[0]?.id;
  if (!appId) {
    return {
      ok: false,
      store: 'apple',
      reason: 'unavailable',
      detail: `No App Store Connect app record was found for ${bundleId}. Creating it is a console step.`,
    };
  }
  const versionResponse = await http({
    method: 'GET',
    url: `https://api.appstoreconnect.apple.com/v1/apps/${appId}/appStoreVersions?limit=1`,
    headers,
  });
  if (versionResponse.status < 200 || versionResponse.status >= 300) {
    return {
      ok: false,
      store: 'apple',
      reason: 'unavailable',
      detail: `App Store Connect returned HTTP ${versionResponse.status} while reading the newest version.`,
    };
  }
  const versions = JSON.parse(versionResponse.body) as {
    data?: Array<{
      attributes?: { appStoreState?: string; appVersionState?: string; versionString?: string };
    }>;
  };
  const attributes = versions.data?.[0]?.attributes;
  const raw = attributes?.appVersionState ?? attributes?.appStoreState ?? '';
  if (!raw) {
    return {
      ok: false,
      store: 'apple',
      reason: 'unavailable',
      detail: `App Store Connect returned no version state for ${bundleId}.`,
    };
  }
  const payload = { appId, bundleId, version: attributes?.versionString, raw };
  return {
    ok: true,
    store: 'apple',
    source: 'live',
    raw,
    payloadHash: sha256(canonicalize(payload)),
    payload,
  };
}

async function readLivePlay(applicationId: string): Promise<StoreRead> {
  if (!applicationId) {
    return {
      ok: false,
      store: 'google',
      reason: 'unavailable',
      detail: 'The packet has no Android application id, so no Play app can be read.',
    };
  }
  if (!playCredsFromEnv()) {
    return {
      ok: false,
      store: 'google',
      reason: 'credentials_missing',
      detail: 'Set AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH to read Google Play.',
    };
  }
  return {
    ok: false,
    store: 'google',
    reason: 'unavailable',
    detail:
      'Google Play track state requires opening an edit, which is a write. Pre-submission verification does not open an edit; use the Play Console, the submit path, or a recorded payload. Nothing is invented.',
  };
}
