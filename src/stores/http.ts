import type { Store } from '../domain.js';

export type HttpRequest = {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
};

export type HttpResponse = {
  status: number;
  body: string;
  headers: Record<string, string>;
};

export type HttpClient = (request: HttpRequest) => Promise<HttpResponse>;

const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g;
const BEARER = /Bearer\s+[A-Za-z0-9\-._~+/=]+/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  const needles = secrets.filter((item) => item.length >= 8).sort((a, b) => b.length - a.length);
  for (const secret of needles) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[redacted]');
    }
  }
  return out
    .replace(PEM_BLOCK, '[redacted]')
    .replace(BEARER, 'Bearer [redacted]')
    .replace(JWT_PATTERN, '[redacted]');
}

export function fetchHttpClient(): HttpClient {
  return async (request) => {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body as BodyInit | undefined,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error(`Store HTTP redirect (${response.status}) was not followed`);
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { status: response.status, body: await response.text(), headers };
  };
}

export class StoreCallError extends Error {
  readonly store: Store;
  readonly operation: string;
  readonly status: number;
  readonly body: string;
  readonly retryAfterMs?: number;

  constructor(
    store: Store,
    operation: string,
    status: number,
    body: string,
    retryAfterMs?: number,
  ) {
    super(`${store} ${operation} failed with HTTP ${status}`);
    this.name = 'StoreCallError';
    this.store = store;
    this.operation = operation;
    this.status = status;
    this.body = body;
    if (retryAfterMs !== undefined) {
      this.retryAfterMs = retryAfterMs;
    }
  }
}

/** `Retry-After` as delta-seconds or an HTTP-date. */
export function retryAfterMs(
  headers: Record<string, string>,
  now = Date.now(),
): number | undefined {
  const value = headers['retry-after'] ?? headers['Retry-After'];
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(Number(trimmed) * 1000);
  }
  const when = Date.parse(trimmed);
  if (Number.isFinite(when)) {
    return Math.max(0, when - now);
  }
  return undefined;
}

export class SubmitDriftError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'SubmitDriftError';
  }
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

export function readJson(text: string): unknown {
  if (text.trim().length === 0) {
    return {};
  }
  return JSON.parse(text) as unknown;
}

export function dataArray(body: unknown): Array<Record<string, unknown>> {
  const data = asRecord(body)?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  return data.flatMap((item) => {
    const record = asRecord(item);
    return record ? [record] : [];
  });
}

export function dataObject(body: unknown): Record<string, unknown> | undefined {
  return asRecord(asRecord(body)?.data);
}

export function attributesOf(resource: Record<string, unknown>): Record<string, unknown> {
  return asRecord(resource.attributes) ?? {};
}

export function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function relationshipId(
  resource: Record<string, unknown>,
  name: string,
): string | undefined {
  const relationship = asRecord(asRecord(resource.relationships)?.[name]);
  const data = asRecord(relationship?.data);
  return stringField(data ?? {}, 'id');
}

export function includedResource(
  body: unknown,
  type: string,
  id: string,
): Record<string, unknown> | undefined {
  const included = asRecord(body)?.included;
  if (!Array.isArray(included)) {
    return undefined;
  }
  for (const item of included) {
    const record = asRecord(item);
    if (record?.type === type && record.id === id) {
      return record;
    }
  }
  return undefined;
}

export async function sendJson(
  http: HttpClient,
  request: HttpRequest,
  secrets: string[],
  store: Store,
  operation: string,
): Promise<{ status: number; body: unknown; text: string }> {
  const response = await http(request);
  if (response.status >= 300 && response.status < 400) {
    throw new StoreCallError(store, operation, response.status, 'redirect');
  }
  const text = redactSecrets(response.body, secrets);
  if (response.status < 200 || response.status >= 300) {
    const retryAfter = response.status === 429 ? retryAfterMs(response.headers) : undefined;
    throw new StoreCallError(store, operation, response.status, text, retryAfter);
  }
  try {
    return { status: response.status, body: readJson(response.body), text };
  } catch {
    throw new StoreCallError(store, operation, response.status, text);
  }
}

export function authorize(
  http: HttpClient,
  store: Store,
  token: string,
  secrets: string[],
): HttpClient {
  secrets.push(token);
  return (request) => {
    const headers = { ...(request.headers ?? {}) };
    if (!headers.Authorization && !headers.authorization && storeHost(store, request.url)) {
      headers.Authorization = `Bearer ${token}`;
    }
    return http({ ...request, headers });
  };
}

function storeHost(store: Store, url: string): boolean {
  const host = new URL(url).host;
  if (store === 'apple') {
    return host === 'api.appstoreconnect.apple.com';
  }
  return (
    host === 'androidpublisher.googleapis.com' ||
    host === 'oauth2.googleapis.com' ||
    host === 'www.googleapis.com'
  );
}

export function truncate(text: string, max = 500): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}…`;
}
