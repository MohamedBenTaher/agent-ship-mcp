import { readFileSync } from 'node:fs';
import type { InternalStatus, PacketManifest, Store } from '../domain.js';
import { assertNever } from '../domain.js';
import { mapAppleState } from '../monitor/machine.js';
import { type Clock, SERVER_ERROR_BACKOFF_MS, systemClock } from '../monitor/wait.js';
import { explainStoreError } from '../translate/translate.js';
import { submitApple } from './apple-submit.js';
import { appleCredsFromEnv, playCredsFromEnv } from './clients.js';
import {
  authorize,
  type HttpClient,
  redactSecrets,
  StoreCallError,
  SubmitDriftError,
  truncate,
} from './http.js';
import { exchangePlayToken, loadServiceAccount, signAppleJwt, signPlayAssertion } from './jwt.js';
import { submitPlay } from './play-submit.js';
import { pollApple, pollPlay } from './poll.js';
import { type ReconcileKind, reconcileInFlight } from './reconcile.js';
import { type ExecutedStep, loadBook, type ManualStep, recall, remoteIdsFrom } from './steps.js';

export type { ExecutedStep, ManualStep };

export type LiveSubmitRequest = {
  manifest: PacketManifest;
  store: Store;
  http: HttpClient;
  now?: () => Date;
  release: 'manual' | 'automatic';
  buildId?: string;
  playVersionCode?: number;
  playTrack?: string;
  playBundlePath?: string;
  playDataSafetyFiled?: boolean;
};

export type LiveSubmitResult = {
  status: InternalStatus;
  remoteIds: Record<string, string>;
  manualSteps: ManualStep[];
  executed: ExecutedStep[];
  raw: string;
};

export async function reconcileAmbiguousAttempt(input: {
  manifest: PacketManifest;
  store: Store;
  http: HttpClient;
  requestHash: string;
}): Promise<ReconcileKind> {
  const http = await authorizedClient(input.store, input.http, collectSecrets(input.store));
  return reconcileInFlight({ ...input, http });
}

export async function runLiveStore(input: LiveSubmitRequest): Promise<LiveSubmitResult> {
  const now = input.now ?? (() => new Date());
  const secrets = collectSecrets(input.store);
  try {
    const http = await authorizedClient(input.store, input.http, secrets);
    if (input.store === 'apple') {
      const result = await submitApple({
        manifest: input.manifest,
        http,
        now,
        secrets,
        release: input.release,
        buildId: input.buildId,
      });
      const status = appleStatus(result.stopped, result.state);
      return {
        status,
        remoteIds: remoteIdsFrom(result.book),
        manualSteps: result.manual,
        executed: result.book.executed,
        raw: result.state ?? status,
      };
    }
    if (input.store === 'google') {
      const result = await submitPlay({
        manifest: input.manifest,
        http,
        now,
        secrets,
        release: input.release,
        playVersionCode: input.playVersionCode,
        playTrack: input.playTrack,
        playBundlePath: input.playBundlePath,
        playDataSafetyFiled: input.playDataSafetyFiled,
      });
      return {
        status: result.stopped,
        remoteIds: remoteIdsFrom(result.book),
        manualSteps: result.manual,
        executed: result.book.executed,
        raw: result.raw,
      };
    }
    return assertNever(input.store, 'runLiveStore');
  } catch (error) {
    const failed = failureResult(input.store, error, secrets);
    const book = loadBook(input.manifest.id, input.store, now);
    for (const operation of book.known.keys()) {
      recall(book, operation);
    }
    return {
      ...failed,
      remoteIds: { ...remoteIdsFrom(book), ...failed.remoteIds },
      executed: book.executed,
    };
  }
}

export async function pollLiveStore(input: {
  manifest: PacketManifest;
  store: Store;
  http: HttpClient;
  clock?: Clock;
}): Promise<{ raw: string; internal: InternalStatus; retryAfterMs?: number } | undefined> {
  const secrets = collectSecrets(input.store);
  const clock = input.clock ?? systemClock();
  let serverErrors = 0;
  while (true) {
    try {
      const http = await authorizedClient(input.store, input.http, secrets);
      if (input.store === 'apple') {
        return await pollApple({ manifest: input.manifest, http, secrets });
      }
      if (input.store === 'google') {
        return await pollPlay({ manifest: input.manifest, http, secrets });
      }
      return assertNever(input.store, 'pollLiveStore');
    } catch (error) {
      if (error instanceof StoreCallError && error.status === 429) {
        return {
          raw: '429',
          internal: 'failed_retryable',
          retryAfterMs: error.retryAfterMs ?? SERVER_ERROR_BACKOFF_MS,
        };
      }
      if (
        error instanceof StoreCallError &&
        error.status >= 500 &&
        error.status < 600 &&
        serverErrors === 0
      ) {
        serverErrors += 1;
        await clock.sleep(SERVER_ERROR_BACKOFF_MS);
        continue;
      }
      const redacted = redactSecrets(
        error instanceof Error ? error.message : 'poll failed',
        secrets,
      );
      return { raw: truncate(redacted), internal: 'failed_retryable' };
    }
  }
}

async function authorizedClient(
  store: Store,
  http: HttpClient,
  secrets: string[],
): Promise<HttpClient> {
  if (store === 'apple') {
    const creds = appleCredsFromEnv();
    if (!creds) {
      throw new Error('credentials missing');
    }
    secrets.push(readFileSync(creds.keyPath, 'utf8'));
    return authorize(http, 'apple', signAppleJwt(creds), secrets);
  }
  if (store === 'google') {
    const creds = playCredsFromEnv();
    if (!creds) {
      throw new Error('credentials missing');
    }
    const account = loadServiceAccount(creds.serviceAccountPath);
    secrets.push(account.private_key);
    const assertion = signPlayAssertion(creds.serviceAccountPath);
    const token = await exchangePlayToken(assertion, http, secrets);
    return authorize(http, 'google', token, secrets);
  }
  return assertNever(store, 'authorizedClient');
}

function collectSecrets(store: Store): string[] {
  if (store === 'apple') {
    const creds = appleCredsFromEnv();
    return creds ? [creds.keyId, creds.issuerId] : [];
  }
  return [];
}

function appleStatus(
  stopped: 'submitted' | 'needs_human' | 'adopted',
  state: string | undefined,
): InternalStatus {
  if (stopped === 'needs_human') {
    return 'needs_human';
  }
  if (stopped === 'adopted') {
    return state ? mapAppleState(state) : 'unknown';
  }
  return 'submitted';
}

function failureResult(store: Store, error: unknown, secrets: string[]): LiveSubmitResult {
  if (error instanceof SubmitDriftError) {
    return {
      status: 'needs_human',
      remoteIds: {},
      executed: [],
      raw: 'submit.drift',
      manualSteps: [
        {
          title: 'submit.drift',
          detail: redactSecrets(error.message, secrets),
        },
      ],
    };
  }
  const body = error instanceof StoreCallError ? error.body : '';
  const statusCode = error instanceof StoreCallError ? String(error.status) : undefined;
  const message = redactSecrets(
    error instanceof Error ? error.message : 'Store request failed',
    secrets,
  );
  const translation = explainStoreError({
    store,
    rawText: redactSecrets(body || message, secrets),
    code: statusCode,
  });
  const retryable = translation.class === 'rate_limit' || translation.class === 'transient';
  return {
    status: retryable ? 'failed_retryable' : 'needs_human',
    remoteIds: {},
    executed: [],
    raw: translation.class,
    manualSteps: [
      {
        title: `store.${translation.class}`,
        detail: truncate(`${translation.summary} ${redactSecrets(body, secrets)}`.trim()),
      },
    ],
  };
}
