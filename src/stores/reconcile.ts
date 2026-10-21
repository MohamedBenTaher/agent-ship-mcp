import { listSubmitSteps, saveSubmitStep } from '../db.js';
import { canonicalize, type PacketManifest, type Store, sha256 } from '../domain.js';
import {
  asRecord,
  attributesOf,
  dataArray,
  type HttpClient,
  readJson,
  stringField,
} from './http.js';

const APPLE = 'https://api.appstoreconnect.apple.com';
const PLAY = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

const APPLE_VERSION_FIELDS = [
  'description',
  'keywords',
  'promotionalText',
  'whatsNew',
  'supportUrl',
  'marketingUrl',
] as const;

const APPLE_INFO_FIELDS = ['name', 'subtitle', 'privacyPolicyUrl'] as const;

export type RequestDocument = {
  store: Store;
  entries: Array<Record<string, string>>;
};

export type ReconcileKind = 'absent' | 'match' | 'drift';

/**
 * The comparable store body for one packet. Live `request_hash` is the hash of
 * this document. A remote read is reduced to the same shape before compare.
 */
export function liveRequestDocument(manifest: PacketManifest, store: Store): RequestDocument {
  if (store === 'apple') {
    return { store, entries: appleEntries(manifest.metadata.apple ?? {}) };
  }
  if (store === 'google') {
    return { store, entries: playEntries(manifest.metadata.google ?? {}) };
  }
  return assertStore(store);
}

export function liveRequestHash(manifest: PacketManifest, store: Store): string {
  return sha256(canonicalize(liveRequestDocument(manifest, store)));
}

export async function reconcileInFlight(input: {
  manifest: PacketManifest;
  store: Store;
  http: HttpClient;
  requestHash: string;
}): Promise<ReconcileKind> {
  if (input.store === 'apple') {
    return reconcileApple(input.manifest, input.http, input.requestHash);
  }
  if (input.store === 'google') {
    return reconcilePlay(input.manifest, input.http, input.requestHash);
  }
  return assertStore(input.store);
}

function appleEntries(
  locales: Record<string, Record<string, string>>,
): Array<Record<string, string>> {
  return Object.keys(locales)
    .sort()
    .map((locale) => {
      const fields = locales[locale] ?? {};
      return {
        locale,
        ...picked(fields, APPLE_VERSION_FIELDS),
        ...picked(fields, APPLE_INFO_FIELDS),
      };
    });
}

function playEntries(
  locales: Record<string, Record<string, string>>,
): Array<Record<string, string>> {
  return Object.keys(locales)
    .sort()
    .map((locale) => {
      const fields = locales[locale] ?? {};
      const full = fields.fullDescription?.trim() || fields.description?.trim();
      return {
        locale,
        ...picked(fields, ['title', 'shortDescription']),
        ...(full ? { fullDescription: full } : {}),
      };
    });
}

function picked(fields: Record<string, string>, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = fields[key]?.trim();
    if (value) {
      out[key] = value;
    }
  }
  return out;
}

async function reconcileApple(
  manifest: PacketManifest,
  http: HttpClient,
  requestHash: string,
): Promise<ReconcileKind> {
  const bundleId = identityValue(manifest, 'bundleId');
  const version = identityValue(manifest, 'version');
  if (!bundleId || !version) {
    return 'absent';
  }
  const apps = await getJson(
    http,
    `${APPLE}/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&limit=5`,
  );
  const app = dataArray(apps).find(
    (item) => stringField(attributesOf(item), 'bundleId') === bundleId,
  );
  const appId = stringField(app ?? {}, 'id');
  if (!appId) {
    return 'absent';
  }
  const listed = await getJson(
    http,
    `${APPLE}/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&filter[versionString]=${encodeURIComponent(version)}&limit=5`,
  );
  const found = dataArray(listed).find(
    (item) => stringField(attributesOf(item), 'versionString') === version,
  );
  const versionId = stringField(found ?? {}, 'id');
  if (!versionId) {
    return 'absent';
  }
  const localizations = await getJson(
    http,
    `${APPLE}/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations?limit=50`,
  );
  const infos = await getJson(http, `${APPLE}/v1/apps/${appId}/appInfos?limit=10`);
  const info = dataArray(infos)[0];
  const infoId = stringField(info ?? {}, 'id');
  const infoLocalizations = infoId
    ? await getJson(http, `${APPLE}/v1/appInfos/${infoId}/appInfoLocalizations?limit=50`)
    : undefined;
  const remote = appleRemoteDocument(
    dataArray(localizations),
    infoLocalizations ? dataArray(infoLocalizations) : [],
  );
  if (sha256(canonicalize(remote)) !== requestHash) {
    return 'drift';
  }
  const now = new Date().toISOString();
  saveSubmitStep({
    packetId: manifest.id,
    store: 'apple',
    operation: 'apple.ensure_version',
    resourceId: versionId,
    createdAt: now,
  });
  for (const entry of remote.entries) {
    const locale = entry.locale;
    if (!locale) {
      continue;
    }
    saveSubmitStep({
      packetId: manifest.id,
      store: 'apple',
      operation: `apple.localization.${locale}`,
      resourceId: `adopted-${locale}`,
      createdAt: now,
    });
    if (APPLE_INFO_FIELDS.some((key) => entry[key])) {
      saveSubmitStep({
        packetId: manifest.id,
        store: 'apple',
        operation: `apple.app_info.${locale}`,
        resourceId: `adopted-info-${locale}`,
        createdAt: now,
      });
    }
  }
  return 'match';
}

function appleRemoteDocument(
  localizations: Array<Record<string, unknown>>,
  infoLocalizations: Array<Record<string, unknown>>,
): RequestDocument {
  const byLocale = new Map<string, Record<string, string>>();
  const slot = (locale: string): Record<string, string> => {
    const current = byLocale.get(locale);
    if (current) {
      return current;
    }
    const created = { locale };
    byLocale.set(locale, created);
    return created;
  };
  for (const item of localizations) {
    const attributes = attributesOf(item);
    const locale = stringField(attributes, 'locale');
    if (!locale) {
      continue;
    }
    Object.assign(slot(locale), picked(stringRecord(attributes), APPLE_VERSION_FIELDS));
  }
  for (const item of infoLocalizations) {
    const attributes = attributesOf(item);
    const locale = stringField(attributes, 'locale');
    if (!locale) {
      continue;
    }
    Object.assign(slot(locale), picked(stringRecord(attributes), APPLE_INFO_FIELDS));
  }
  return {
    store: 'apple',
    entries: [...byLocale.values()].sort((left, right) =>
      (left.locale ?? '').localeCompare(right.locale ?? ''),
    ),
  };
}

async function reconcilePlay(
  manifest: PacketManifest,
  http: HttpClient,
  requestHash: string,
): Promise<ReconcileKind> {
  const packageName = identityValue(manifest, 'applicationId');
  const edit = listSubmitSteps(manifest.id, 'google').find(
    (step) => step.operation === 'google.edit',
  );
  if (!packageName || !edit) {
    // Android Publisher has no documented list of open edits. Without the id
    // already stored for this packet, the remote body cannot be read.
    return 'absent';
  }
  const editId = edit.resourceId;
  const current = await getJson(
    http,
    `${PLAY}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}`,
  );
  if (!current) {
    return 'absent';
  }
  const listed = await getJson(
    http,
    `${PLAY}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/listings`,
  );
  const listings = asRecord(listed)?.listings;
  const remote = playRemoteDocument(Array.isArray(listings) ? listings : []);
  if (sha256(canonicalize(remote)) !== requestHash) {
    return 'drift';
  }
  return 'match';
}

function playRemoteDocument(listings: unknown[]): RequestDocument {
  const entries: Array<Record<string, string>> = [];
  for (const item of listings) {
    const record = asRecord(item);
    if (!record) {
      continue;
    }
    const locale = stringField(record, 'language');
    if (!locale) {
      continue;
    }
    const strings = stringRecord(record);
    const full = strings.fullDescription?.trim();
    entries.push({
      locale,
      ...picked(strings, ['title', 'shortDescription']),
      ...(full ? { fullDescription: full } : {}),
    });
  }
  entries.sort((left, right) => (left.locale ?? '').localeCompare(right.locale ?? ''));
  return { store: 'google', entries };
}

function stringRecord(record: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') {
      out[key] = value;
    }
  }
  return out;
}

async function getJson(http: HttpClient, url: string): Promise<unknown> {
  const response = await http({ method: 'GET', url });
  if (response.status === 404) {
    return undefined;
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Reconcile read failed (${response.status})`);
  }
  return readJson(response.body);
}

function identityValue(
  manifest: PacketManifest,
  field: 'bundleId' | 'version' | 'applicationId',
): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  const record = identity as {
    version?: string;
    ios?: { bundleId?: string };
    android?: { applicationId?: string };
  };
  if (field === 'version') {
    return record.version ?? '';
  }
  if (field === 'bundleId') {
    return record.ios?.bundleId ?? '';
  }
  return record.android?.applicationId ?? '';
}

function assertStore(store: never): never {
  throw new Error(`reconcile: unexpected store ${JSON.stringify(store)}`);
}
