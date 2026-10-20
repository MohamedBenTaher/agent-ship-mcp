import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type Asset, assertNever, canonicalize, type PacketManifest, sha256 } from '../domain.js';
import { packetDir } from '../home.js';
import { playCsvIsImportable } from '../privacy/project.js';
import {
  asRecord,
  type HttpClient,
  StoreCallError,
  SubmitDriftError,
  sendJson,
  stringField,
} from './http.js';
import { loadBook, type ManualStep, recall, remember, type StepBook } from './steps.js';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const UPLOAD = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications';

const IMAGE_TYPES = {
  'play.phone': 'phoneScreenshots',
  'play.feature_graphic': 'featureGraphic',
  'play.icon': 'icon',
} as const;

export type PlaySubmitInput = {
  manifest: PacketManifest;
  http: HttpClient;
  now: () => Date;
  secrets: string[];
  release: 'manual' | 'automatic';
  playVersionCode?: number;
  playTrack?: string;
  playBundlePath?: string;
  playDataSafetyFiled?: boolean;
};

export type PlaySubmitResult = {
  stopped: 'submitted' | 'needs_human';
  manual: ManualStep[];
  book: StepBook;
  raw: string;
};

export async function submitPlay(input: PlaySubmitInput): Promise<PlaySubmitResult> {
  try {
    return await runPlay(input);
  } catch (error) {
    if (!isEditGone(error)) {
      throw error;
    }
    return runPlay(input);
  }
}

async function runPlay(input: PlaySubmitInput): Promise<PlaySubmitResult> {
  const book = loadBook(input.manifest.id, 'google', input.now);
  const manual: ManualStep[] = [];
  const packageName = applicationId(input.manifest);
  if (!packageName) {
    manual.push({
      title: 'project.identity.android',
      detail: 'The sealed packet has no Android application id.',
    });
    return { stopped: 'needs_human', manual, book, raw: 'local' };
  }
  if (recall(book, 'google.commit')) {
    await fileDataSafety(input, book, packageName, manual);
    return {
      stopped: dataSafetyUnfinished(manual) ? 'needs_human' : 'submitted',
      manual,
      book,
      raw: 'committed',
    };
  }
  const editId = await ensureEdit(input, book, packageName);
  await writeListings(input, book, packageName, editId);
  await uploadImages(input, book, packageName, editId);
  const versionCode = await maybeUploadBundle(input, book, packageName, editId);
  await maybeUpdateTrack(input, book, packageName, editId, versionCode);
  await validateEdit(input, packageName, editId);
  await commitEdit(input, book, packageName, editId);
  await fileDataSafety(input, book, packageName, manual);
  return {
    stopped: dataSafetyUnfinished(manual) ? 'needs_human' : 'submitted',
    manual,
    book,
    raw: 'committed',
  };
}

async function ensureEdit(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
): Promise<string> {
  const saved = recall(book, 'google.edit');
  if (saved) {
    const alive = await editAlive(input, packageName, saved.resourceId);
    if (alive) {
      return saved.resourceId;
    }
    return reopenEdit(input, book, packageName, saved.resourceId);
  }
  return openEdit(input, book, packageName, false);
}

async function openEdit(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  compareBase: boolean,
): Promise<string> {
  const created = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/${encodeURIComponent(packageName)}/edits`,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
    input.secrets,
    'google',
    'google.edit',
  );
  const editId = stringField(asRecord(created.body) ?? {}, 'id');
  if (!editId) {
    throw new Error('Play did not return an edit id');
  }
  const listings = await listListings(input, packageName, editId);
  const hash = sha256(canonicalize(listings));
  const base = book.known.get('google.base');
  if (compareBase && base) {
    const previous = stringField(asRecord(base.detail) ?? {}, 'hash');
    if (previous && previous !== hash) {
      await deleteEdit(input, packageName, editId);
      throw new SubmitDriftError(
        'Play opened a new edit whose listings do not match the previous base. Submit stopped instead of overwriting the console.',
      );
    }
  }
  if (!base) {
    remember(book, 'google.base', editId, { hash });
  }
  remember(book, 'google.edit', editId, { hash });
  return editId;
}

async function reopenEdit(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  staleEditId: string,
): Promise<string> {
  const editId = await openEdit(input, book, packageName, true);
  if (editId === staleEditId) {
    return editId;
  }
  return editId;
}

async function editAlive(
  input: PlaySubmitInput,
  packageName: string,
  editId: string,
): Promise<boolean> {
  try {
    await sendJson(
      input.http,
      {
        method: 'GET',
        url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}`,
      },
      input.secrets,
      'google',
      'google.edit',
    );
    return true;
  } catch (error) {
    if (isEditGone(error)) {
      return false;
    }
    throw error;
  }
}

async function writeListings(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  editId: string,
): Promise<void> {
  const locales = input.manifest.metadata.google ?? {};
  for (const [locale, fields] of Object.entries(locales)) {
    const operation = `google.listing.${editId}.${locale}`;
    if (recall(book, operation)) {
      continue;
    }
    const body = {
      language: locale,
      title: fields.title ?? '',
      fullDescription: fields.fullDescription ?? fields.description ?? '',
      shortDescription: fields.shortDescription ?? '',
    };
    await sendJson(
      input.http,
      {
        method: 'PUT',
        url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/listings/${encodeURIComponent(locale)}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      input.secrets,
      'google',
      operation,
    );
    remember(book, operation, locale, { editId });
  }
}

async function uploadImages(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  editId: string,
): Promise<void> {
  const groups = new Map<string, Asset[]>();
  for (const asset of input.manifest.assets) {
    const imageType = imageTypeFor(asset.slot);
    if (!imageType) {
      continue;
    }
    const key = `${asset.locale}:${imageType}`;
    const group = groups.get(key) ?? [];
    group.push(asset);
    groups.set(key, group);
  }
  for (const [key, assets] of groups) {
    const [locale, imageType] = key.split(':');
    if (!locale || !imageType) {
      continue;
    }
    const operation = `google.images.${editId}.${locale}.${imageType}`;
    if (recall(book, operation)) {
      continue;
    }
    await sendJson(
      input.http,
      {
        method: 'DELETE',
        url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/listings/${encodeURIComponent(locale)}/${imageType}`,
      },
      input.secrets,
      'google',
      operation,
    );
    const ids: string[] = [];
    for (const asset of assets) {
      const bytes = readFileSync(resolveAsset(input.manifest, asset));
      const uploaded = await sendJson(
        input.http,
        {
          method: 'POST',
          url: `${UPLOAD}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/listings/${encodeURIComponent(locale)}/${imageType}`,
          headers: { 'Content-Type': contentType(asset) },
          body: bytes,
        },
        input.secrets,
        'google',
        operation,
      );
      const image = asRecord(asRecord(uploaded.body)?.image);
      ids.push(image ? (stringField(image, 'id') ?? asset.sha256) : asset.sha256);
    }
    remember(book, operation, ids[0] ?? imageType, { editId, ids });
  }
}

async function maybeUploadBundle(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  editId: string,
): Promise<number | undefined> {
  if (!input.playBundlePath) {
    return input.playVersionCode;
  }
  const operation = `google.bundle.${editId}`;
  const saved = recall(book, operation);
  if (saved) {
    const stored = asRecord(saved.detail);
    const code = stored?.versionCode;
    return typeof code === 'number' ? code : input.playVersionCode;
  }
  const bytes = readFileSync(input.playBundlePath);
  const uploaded = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${UPLOAD}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/bundles`,
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes,
    },
    input.secrets,
    'google',
    operation,
  );
  const record = asRecord(uploaded.body) ?? {};
  const versionCode = numberField(record, 'versionCode') ?? input.playVersionCode;
  remember(book, operation, String(versionCode ?? 'bundle'), { versionCode });
  return versionCode;
}

async function maybeUpdateTrack(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  editId: string,
  versionCode: number | undefined,
): Promise<void> {
  if (versionCode === undefined) {
    return;
  }
  const track = input.playTrack?.trim() || 'production';
  const operation = `google.track.${editId}.${track}.${versionCode}`;
  if (recall(book, operation)) {
    return;
  }
  let releases: unknown[] = [];
  try {
    const current = await sendJson(
      input.http,
      {
        method: 'GET',
        url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/tracks/${encodeURIComponent(track)}`,
      },
      input.secrets,
      'google',
      operation,
    );
    const record = asRecord(current.body) ?? {};
    releases = Array.isArray(record.releases) ? [...record.releases] : [];
  } catch (error) {
    if (!(error instanceof StoreCallError) || error.status !== 404) {
      throw error;
    }
  }
  const code = String(versionCode);
  const already = releases.some((release) => {
    const item = asRecord(release);
    const codes = item?.versionCodes;
    return Array.isArray(codes) && codes.map(String).includes(code);
  });
  if (!already) {
    const status = input.release === 'automatic' ? 'completed' : 'draft';
    const notes = releaseNotes(input.manifest);
    releases.push({
      name: identityVersion(input.manifest),
      versionCodes: [code],
      status,
      ...(notes.length > 0 ? { releaseNotes: notes } : {}),
    });
    await sendJson(
      input.http,
      {
        method: 'PUT',
        url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/tracks/${encodeURIComponent(track)}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track, releases }),
      },
      input.secrets,
      'google',
      operation,
    );
  }
  remember(book, operation, code, { track, versionCode, release: input.release });
}

async function validateEdit(
  input: PlaySubmitInput,
  packageName: string,
  editId: string,
): Promise<void> {
  await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}:validate`,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
    input.secrets,
    'google',
    'google.validate',
  );
}

async function commitEdit(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  editId: string,
): Promise<void> {
  if (recall(book, 'google.commit')) {
    return;
  }
  await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`,
    },
    input.secrets,
    'google',
    'google.commit',
  );
  const versionCode = input.playVersionCode;
  const track = input.playTrack?.trim() || (versionCode === undefined ? '' : 'production');
  remember(book, 'google.commit', editId, {
    ...(versionCode === undefined ? {} : { versionCode, track }),
  });
}

async function fileDataSafety(
  input: PlaySubmitInput,
  book: StepBook,
  packageName: string,
  manual: ManualStep[],
): Promise<void> {
  if (recall(book, 'google.data_safety')) {
    return;
  }
  const csvPath = path.join(packetDir(input.manifest.id), 'play-data-safety.csv');
  const csv = input.manifest.privacy.playCsv;
  if (input.playDataSafetyFiled) {
    remember(book, 'google.data_safety', packageName, { filed: 'human' });
    return;
  }
  const rows = csv
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  if (!input.manifest.privacy.confirmed || !playCsvIsImportable(csv)) {
    manual.push({
      title: 'privacy.data_safety',
      detail: [
        'Play Data safety was not posted.',
        'The write API is POST /androidpublisher/v3/applications/{packageName}/dataSafety with { safetyLabels } set to a Play Console CSV export.',
        'This packet CSV is a projection, not that export, unless it is marked importable.',
        `CSV path: ${csvPath}`,
      ].join(' '),
    });
    return;
  }
  try {
    await sendJson(
      input.http,
      {
        method: 'POST',
        url: `${API}/${encodeURIComponent(packageName)}/dataSafety`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ safetyLabels: rows.join('\n') }),
      },
      input.secrets,
      'google',
      'google.data_safety',
    );
    remember(book, 'google.data_safety', packageName, { rows: rows.length });
  } catch (error) {
    manual.push({
      title: 'privacy.data_safety.failed',
      detail:
        `Data safety POST failed. The listing commit was kept. Upload ${csvPath} in Play Console. ${error instanceof Error ? error.message : ''}`.trim(),
    });
  }
}

async function listListings(
  input: PlaySubmitInput,
  packageName: string,
  editId: string,
): Promise<unknown[]> {
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/listings`,
    },
    input.secrets,
    'google',
    'google.list_listings',
  );
  const listings = asRecord(listed.body)?.listings;
  return Array.isArray(listings) ? listings : [];
}

async function deleteEdit(
  input: PlaySubmitInput,
  packageName: string,
  editId: string,
): Promise<void> {
  await sendJson(
    input.http,
    {
      method: 'DELETE',
      url: `${API}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}`,
    },
    input.secrets,
    'google',
    'google.delete_edit',
  );
}

function dataSafetyUnfinished(manual: ManualStep[]): boolean {
  return manual.some(
    (step) => step.title === 'privacy.data_safety' || step.title === 'privacy.data_safety.failed',
  );
}

function imageTypeFor(slot: Asset['slot']): string | undefined {
  switch (slot) {
    case 'play.phone':
    case 'play.feature_graphic':
    case 'play.icon':
      return IMAGE_TYPES[slot];
    case 'apple.iphone':
    case 'apple.ipad':
      return undefined;
    default:
      return assertNever(slot, 'imageTypeFor');
  }
}

function contentType(asset: Asset): string {
  return asset.format === 'jpeg' ? 'image/jpeg' : 'image/png';
}

function resolveAsset(manifest: PacketManifest, asset: Asset): string {
  if (path.isAbsolute(asset.path)) {
    return asset.path;
  }
  return path.join(packetDir(manifest.id), asset.path);
}

function applicationId(manifest: PacketManifest): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  const android = (identity as { android?: { applicationId?: string } }).android;
  return android?.applicationId ?? '';
}

function identityVersion(manifest: PacketManifest): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  return (identity as { version?: string }).version ?? '';
}

function releaseNotes(manifest: PacketManifest): Array<{ language: string; text: string }> {
  const locales = manifest.metadata.google ?? {};
  const notes: Array<{ language: string; text: string }> = [];
  for (const [language, fields] of Object.entries(locales)) {
    const text = fields.whatsNew?.trim() || fields.shortDescription?.trim();
    if (text) {
      notes.push({ language, text });
    }
  }
  return notes;
}

function numberField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

function isEditGone(error: unknown): boolean {
  if (!(error instanceof StoreCallError)) {
    return false;
  }
  if (/edit has expired|has been deleted|editExpired/i.test(error.body)) {
    return true;
  }
  // The insert itself uses this operation. A 404 there means the app record is missing.
  return error.status === 404 && error.operation !== 'google.edit';
}
