import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Asset, PacketManifest, PacketReview } from '../domain.js';
import { packetDir } from '../home.js';
import {
  attributesOf,
  dataArray,
  dataObject,
  type HttpClient,
  includedResource,
  relationshipId,
  StoreCallError,
  sendJson,
  stringField,
} from './http.js';
import { loadBook, type ManualStep, recall, remember, type StepBook } from './steps.js';

const API = 'https://api.appstoreconnect.apple.com';

// Apple lists these ScreenshotDisplayType values on the screenshot-set collection.
// The snapshot's Dynamic Island medium pixels are 1179×2556 and 1206×2622.
// The snapshot's 13-inch pixels are 2048×2732 and 2064×2752.
// Apple does not publish a pixel-to-enum table. These two enums are the 6.1-inch
// and 12.9-inch (3rd generation) classes, which are the classes whose accepted
// sizes match those pairs. A dimension rejection stays unfinished and is translated
// as an asset error. See DECISIONS.md.
const IPHONE_DISPLAY = 'APP_IPHONE_61';
const IPAD_DISPLAY = 'APP_IPAD_PRO_3GEN_129';

const LOCKED_STATES = new Set([
  'READY_FOR_REVIEW',
  'WAITING_FOR_REVIEW',
  'IN_REVIEW',
  'PENDING_DEVELOPER_RELEASE',
  'PENDING_APPLE_RELEASE',
  'PROCESSING_FOR_APP_STORE',
  'READY_FOR_SALE',
]);

export type AppleSubmitInput = {
  manifest: PacketManifest;
  http: HttpClient;
  now: () => Date;
  secrets: string[];
  release: 'manual' | 'automatic';
  buildId?: string;
};

export type AppleSubmitResult = {
  stopped: 'submitted' | 'needs_human' | 'adopted';
  state?: string;
  manual: ManualStep[];
  book: StepBook;
};

export async function submitApple(input: AppleSubmitInput): Promise<AppleSubmitResult> {
  const book = loadBook(input.manifest.id, 'apple', input.now);
  const manual: ManualStep[] = [];
  const bundleId = identityString(input.manifest, 'bundleId');
  const version = identityString(input.manifest, 'version');
  if (!bundleId || !version) {
    manual.push({
      title: 'project.identity.ios',
      detail: 'The sealed packet has no iOS bundle id or marketing version.',
    });
    return { stopped: 'needs_human', manual, book };
  }
  const appId = await resolveApp(input, book, bundleId, manual);
  if (!appId) {
    return { stopped: 'needs_human', manual, book };
  }
  const versionResource = await ensureVersion(input, book, appId, version, manual);
  if (!versionResource) {
    return { stopped: 'needs_human', manual, book };
  }
  const state = versionState(versionResource);
  if (state && LOCKED_STATES.has(state)) {
    manual.push({
      title: 'submit.version.existing',
      detail: `App Store version ${version} is already ${state}. No second version was created.`,
    });
    manual.push(privacyChecklist(input.manifest));
    rememberReviewIfPresent(book, versionResource);
    return { stopped: 'adopted', state, manual, book };
  }
  await patchVersionMeta(input, book, versionResource);
  await writeVersionLocalizations(input, book, resourceId(versionResource));
  await writeAppInfo(input, book, appId, manual);
  await writeReviewDetail(input, book, resourceId(versionResource), manual);
  await uploadScreenshots(input, book);
  const build = await attachBuild(input, book, appId, version, resourceId(versionResource), manual);
  if (!build) {
    manual.push({
      title: 'submit.build_missing',
      detail: `No processed build is attached for marketing version ${version}. Upload a build, then submit this packet again. The version and screenshots already recorded will be reused.`,
    });
    manual.push(privacyChecklist(input.manifest));
    return { stopped: 'needs_human', manual, book };
  }
  await submitReview(input, book, appId, resourceId(versionResource));
  manual.push(privacyChecklist(input.manifest));
  return { stopped: 'submitted', state: 'WAITING_FOR_REVIEW', manual, book };
}

async function resolveApp(
  input: AppleSubmitInput,
  book: StepBook,
  bundleId: string,
  manual: ManualStep[],
): Promise<string | undefined> {
  const saved = recall(book, 'apple.resolve_app');
  if (saved) {
    return saved.resourceId;
  }
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&limit=5`,
    },
    input.secrets,
    'apple',
    'apple.resolve_app',
  );
  const apps = dataArray(listed.body);
  const match = apps.filter((app) => stringField(attributesOf(app), 'bundleId') === bundleId);
  const chosen = match.length > 0 ? match : apps;
  if (chosen.length === 0) {
    manual.push({
      title: 'apple.app_record.missing',
      detail: `No App Store Connect app has bundle id ${bundleId}. Create the app record in the website. POST /v1/apps is not called.`,
    });
    return undefined;
  }
  if (chosen.length > 1) {
    manual.push({
      title: 'apple.app_record.ambiguous',
      detail: `More than one app matched bundle id ${bundleId}. Submit did not pick one.`,
    });
    return undefined;
  }
  const id = resourceId(chosen[0] ?? {});
  remember(book, 'apple.resolve_app', id, { bundleId });
  return id;
}

async function ensureVersion(
  input: AppleSubmitInput,
  book: StepBook,
  appId: string,
  version: string,
  manual: ManualStep[],
): Promise<Record<string, unknown> | undefined> {
  const saved = recall(book, 'apple.ensure_version');
  if (saved) {
    const current = await readVersion(input, saved.resourceId);
    if (current) {
      return current;
    }
  }
  const found = await findVersion(input, appId, version);
  if (found) {
    remember(book, 'apple.ensure_version', resourceId(found), { version });
    return found;
  }
  try {
    const created = await sendJson(
      input.http,
      {
        method: 'POST',
        url: `${API}/v1/appStoreVersions`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            type: 'appStoreVersions',
            attributes: {
              platform: 'IOS',
              versionString: version,
              releaseType: releaseType(input.release),
            },
            relationships: { app: { data: { type: 'apps', id: appId } } },
          },
        }),
      },
      input.secrets,
      'apple',
      'apple.ensure_version',
    );
    const resource = dataObject(created.body);
    if (!resource) {
      manual.push({
        title: 'apple.version.missing',
        detail: 'App Store Connect did not return a version id.',
      });
      return undefined;
    }
    remember(book, 'apple.ensure_version', resourceId(resource), { version });
    return resource;
  } catch (error) {
    const again = await findVersion(input, appId, version);
    if (again) {
      remember(book, 'apple.ensure_version', resourceId(again), { version, adopted: true });
      return again;
    }
    throw error;
  }
}

async function findVersion(
  input: AppleSubmitInput,
  appId: string,
  version: string,
): Promise<Record<string, unknown> | undefined> {
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&filter[versionString]=${encodeURIComponent(version)}&limit=5`,
    },
    input.secrets,
    'apple',
    'apple.list_versions',
  );
  return dataArray(listed.body).find(
    (item) => stringField(attributesOf(item), 'versionString') === version,
  );
}

async function readVersion(
  input: AppleSubmitInput,
  versionId: string,
): Promise<Record<string, unknown> | undefined> {
  const response = await sendJson(
    input.http,
    { method: 'GET', url: `${API}/v1/appStoreVersions/${versionId}` },
    input.secrets,
    'apple',
    'apple.read_version',
  );
  return dataObject(response.body);
}

async function patchVersionMeta(
  input: AppleSubmitInput,
  book: StepBook,
  version: Record<string, unknown>,
): Promise<void> {
  const versionId = resourceId(version);
  if (recall(book, 'apple.version_meta')) {
    return;
  }
  const fields = primaryFields(input.manifest, 'apple');
  const attributes: Record<string, string> = { releaseType: releaseType(input.release) };
  if (fields.copyright?.trim()) {
    attributes.copyright = fields.copyright.trim();
  }
  await sendJson(
    input.http,
    {
      method: 'PATCH',
      url: `${API}/v1/appStoreVersions/${versionId}`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: { type: 'appStoreVersions', id: versionId, attributes },
      }),
    },
    input.secrets,
    'apple',
    'apple.version_meta',
  );
  remember(book, 'apple.version_meta', versionId, { releaseType: attributes.releaseType });
}

async function writeVersionLocalizations(
  input: AppleSubmitInput,
  book: StepBook,
  versionId: string,
): Promise<void> {
  const locales = input.manifest.metadata.apple ?? {};
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations?limit=50`,
    },
    input.secrets,
    'apple',
    'apple.list_localizations',
  );
  const existing = new Map<string, Record<string, unknown>>();
  for (const item of dataArray(listed.body)) {
    const locale = stringField(attributesOf(item), 'locale');
    if (locale) {
      existing.set(locale, item);
    }
  }
  for (const [locale, fields] of Object.entries(locales)) {
    const operation = `apple.localization.${locale}`;
    if (recall(book, operation)) {
      continue;
    }
    const current = existing.get(locale);
    const attributes = localizationAttributes(fields, locale, !current);
    if (current) {
      const id = resourceId(current);
      await sendJson(
        input.http,
        {
          method: 'PATCH',
          url: `${API}/v1/appStoreVersionLocalizations/${id}`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: { type: 'appStoreVersionLocalizations', id, attributes },
          }),
        },
        input.secrets,
        'apple',
        operation,
      );
      remember(book, operation, id, { locale });
      continue;
    }
    const created = await sendJson(
      input.http,
      {
        method: 'POST',
        url: `${API}/v1/appStoreVersionLocalizations`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            type: 'appStoreVersionLocalizations',
            attributes,
            relationships: {
              appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
            },
          },
        }),
      },
      input.secrets,
      'apple',
      operation,
    );
    const resource = dataObject(created.body);
    remember(book, operation, resource ? resourceId(resource) : locale, { locale });
  }
}

async function writeAppInfo(
  input: AppleSubmitInput,
  book: StepBook,
  appId: string,
  manual: ManualStep[],
): Promise<void> {
  const locales = input.manifest.metadata.apple ?? {};
  let infoId: string | undefined;
  try {
    const listed = await sendJson(
      input.http,
      { method: 'GET', url: `${API}/v1/apps/${appId}/appInfos?limit=10` },
      input.secrets,
      'apple',
      'apple.list_app_infos',
    );
    const infos = dataArray(listed.body);
    const preparing = infos.find(
      (item) => stringField(attributesOf(item), 'state') === 'PREPARE_FOR_SUBMISSION',
    );
    const chosen = preparing ?? infos[0];
    infoId = chosen ? resourceId(chosen) : undefined;
  } catch (error) {
    manual.push({
      title: 'apple.app_info.unavailable',
      detail: `App info localizations were not updated. ${errorText(error)} Privacy policy URL, name, and subtitle stay on the copy sheet.`,
    });
    return;
  }
  if (!infoId) {
    manual.push({
      title: 'apple.app_info.missing',
      detail:
        'No app info resource was returned. Name, subtitle, and privacy policy URL were not written.',
    });
    return;
  }
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/appInfos/${infoId}/appInfoLocalizations?limit=50`,
    },
    input.secrets,
    'apple',
    'apple.list_app_info_localizations',
  );
  const existing = new Map<string, string>();
  for (const item of dataArray(listed.body)) {
    const locale = stringField(attributesOf(item), 'locale');
    if (locale) {
      existing.set(locale, resourceId(item));
    }
  }
  for (const [locale, fields] of Object.entries(locales)) {
    const operation = `apple.app_info.${locale}`;
    if (recall(book, operation)) {
      continue;
    }
    const attributes: Record<string, string> = {};
    if (fields.name?.trim()) {
      attributes.name = fields.name.trim();
    }
    if (fields.subtitle?.trim()) {
      attributes.subtitle = fields.subtitle.trim();
    }
    if (fields.privacyPolicyUrl?.trim()) {
      attributes.privacyPolicyUrl = fields.privacyPolicyUrl.trim();
    }
    if (Object.keys(attributes).length === 0) {
      continue;
    }
    const currentId = existing.get(locale);
    if (currentId) {
      await sendJson(
        input.http,
        {
          method: 'PATCH',
          url: `${API}/v1/appInfoLocalizations/${currentId}`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: { type: 'appInfoLocalizations', id: currentId, attributes },
          }),
        },
        input.secrets,
        'apple',
        operation,
      );
      remember(book, operation, currentId, { locale });
      continue;
    }
    const created = await sendJson(
      input.http,
      {
        method: 'POST',
        url: `${API}/v1/appInfoLocalizations`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            type: 'appInfoLocalizations',
            attributes: { ...attributes, locale },
            relationships: { appInfo: { data: { type: 'appInfos', id: infoId } } },
          },
        }),
      },
      input.secrets,
      'apple',
      operation,
    );
    const resource = dataObject(created.body);
    remember(book, operation, resource ? resourceId(resource) : locale, { locale });
  }
}

async function uploadScreenshots(input: AppleSubmitInput, book: StepBook): Promise<void> {
  const assets = input.manifest.assets.filter(
    (asset) => asset.slot === 'apple.iphone' || asset.slot === 'apple.ipad',
  );
  const byLocale = new Map<string, Asset[]>();
  for (const asset of assets) {
    const group = byLocale.get(asset.locale) ?? [];
    group.push(asset);
    byLocale.set(asset.locale, group);
  }
  for (const [locale, group] of byLocale) {
    const localizationId = recall(book, `apple.localization.${locale}`)?.resourceId;
    if (!localizationId) {
      continue;
    }
    const displayTypes = new Set(group.map((asset) => appleScreenshotDisplayType(asset.slot)));
    for (const display of displayTypes) {
      const setId = await ensureScreenshotSet(input, book, localizationId, locale, display);
      const shots = group.filter((asset) => appleScreenshotDisplayType(asset.slot) === display);
      for (const asset of shots) {
        await uploadOneScreenshot(input, book, setId, asset);
      }
    }
  }
}

async function ensureScreenshotSet(
  input: AppleSubmitInput,
  book: StepBook,
  localizationId: string,
  locale: string,
  display: string,
): Promise<string> {
  const operation = `apple.screenshot_set.${locale}.${display}`;
  const saved = recall(book, operation);
  if (saved) {
    return saved.resourceId;
  }
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/appStoreVersionLocalizations/${localizationId}/appScreenshotSets?filter[screenshotDisplayType]=${encodeURIComponent(display)}&limit=5`,
    },
    input.secrets,
    'apple',
    operation,
  );
  const found = dataArray(listed.body).find(
    (item) => stringField(attributesOf(item), 'screenshotDisplayType') === display,
  );
  if (found) {
    const id = resourceId(found);
    remember(book, operation, id, { locale, display });
    return id;
  }
  const created = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/v1/appScreenshotSets`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          type: 'appScreenshotSets',
          attributes: { screenshotDisplayType: display },
          relationships: {
            appStoreVersionLocalization: {
              data: { type: 'appStoreVersionLocalizations', id: localizationId },
            },
          },
        },
      }),
    },
    input.secrets,
    'apple',
    operation,
  );
  const resource = dataObject(created.body);
  const id = resource ? resourceId(resource) : display;
  remember(book, operation, id, { locale, display });
  return id;
}

async function uploadOneScreenshot(
  input: AppleSubmitInput,
  book: StepBook,
  setId: string,
  asset: Asset,
): Promise<void> {
  const operation = `apple.screenshot.${asset.locale}.${asset.sha256}`;
  if (recall(book, operation)) {
    return;
  }
  const fileName = `${asset.sha256}.${asset.format === 'jpeg' ? 'jpg' : 'png'}`;
  const bytes = readFileSync(resolveAsset(input.manifest, asset));
  const existing = await findScreenshot(input, setId, fileName);
  if (existing && deliveryState(existing) === 'COMPLETE') {
    remember(book, operation, resourceId(existing), { fileName });
    return;
  }
  if (existing && deliveryState(existing) !== 'COMPLETE') {
    await sendJson(
      input.http,
      { method: 'DELETE', url: `${API}/v1/appScreenshots/${resourceId(existing)}` },
      input.secrets,
      'apple',
      operation,
    );
  }
  const reserved = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/v1/appScreenshots`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          type: 'appScreenshots',
          attributes: { fileName, fileSize: bytes.length },
          relationships: {
            appScreenshotSet: { data: { type: 'appScreenshotSets', id: setId } },
          },
        },
      }),
    },
    input.secrets,
    'apple',
    operation,
  );
  const resource = dataObject(reserved.body);
  if (!resource) {
    throw new Error('App Store Connect did not return a screenshot reservation');
  }
  const screenshotId = resourceId(resource);
  await uploadParts(input, attributesOf(resource).uploadOperations, bytes);
  const checksum = createHash('md5').update(bytes).digest('hex');
  await sendJson(
    input.http,
    {
      method: 'PATCH',
      url: `${API}/v1/appScreenshots/${screenshotId}`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          type: 'appScreenshots',
          id: screenshotId,
          attributes: { uploaded: true, sourceFileChecksum: checksum },
        },
      }),
    },
    input.secrets,
    'apple',
    operation,
  );
  remember(book, operation, screenshotId, { fileName, sha256: asset.sha256 });
}

async function findScreenshot(
  input: AppleSubmitInput,
  setId: string,
  fileName: string,
): Promise<Record<string, unknown> | undefined> {
  const listed = await sendJson(
    input.http,
    { method: 'GET', url: `${API}/v1/appScreenshotSets/${setId}/appScreenshots?limit=20` },
    input.secrets,
    'apple',
    'apple.list_screenshots',
  );
  return dataArray(listed.body).find(
    (item) => stringField(attributesOf(item), 'fileName') === fileName,
  );
}

async function uploadParts(
  input: AppleSubmitInput,
  operations: unknown,
  bytes: Buffer,
): Promise<void> {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new Error('Screenshot reservation did not include uploadOperations');
  }
  for (const operation of operations) {
    if (!operation || typeof operation !== 'object') {
      continue;
    }
    const record = operation as Record<string, unknown>;
    const url = stringField(record, 'url');
    const method = stringField(record, 'method') ?? 'PUT';
    const offset = typeof record.offset === 'number' ? record.offset : 0;
    const length = typeof record.length === 'number' ? record.length : bytes.length - offset;
    if (!url) {
      throw new Error('Screenshot upload operation is missing a url');
    }
    const headers: Record<string, string> = {};
    if (Array.isArray(record.requestHeaders)) {
      for (const header of record.requestHeaders) {
        if (!header || typeof header !== 'object') {
          continue;
        }
        const name = stringField(header as Record<string, unknown>, 'name');
        const value = stringField(header as Record<string, unknown>, 'value');
        if (name && value) {
          headers[name] = value;
        }
      }
    }
    await sendJson(
      input.http,
      { method, url, headers, body: bytes.subarray(offset, offset + length) },
      input.secrets,
      'apple',
      'apple.screenshot_upload',
    );
  }
}

async function attachBuild(
  input: AppleSubmitInput,
  book: StepBook,
  appId: string,
  version: string,
  versionId: string,
  manual: ManualStep[],
): Promise<string | undefined> {
  const saved = recall(book, 'apple.attach_build');
  if (saved) {
    return saved.resourceId;
  }
  const buildId = input.buildId ?? (await findBuild(input, appId, version));
  if (!buildId) {
    return undefined;
  }
  try {
    await sendJson(
      input.http,
      {
        method: 'PATCH',
        url: `${API}/v1/appStoreVersions/${versionId}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            type: 'appStoreVersions',
            id: versionId,
            relationships: { build: { data: { type: 'builds', id: buildId } } },
          },
        }),
      },
      input.secrets,
      'apple',
      'apple.attach_build',
    );
  } catch (error) {
    manual.push({
      title: 'apple.attach_build.failed',
      detail: errorText(error),
    });
    throw error;
  }
  remember(book, 'apple.attach_build', buildId, { versionId });
  return buildId;
}

async function findBuild(
  input: AppleSubmitInput,
  appId: string,
  version: string,
): Promise<string | undefined> {
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/builds?filter[app]=${encodeURIComponent(appId)}&filter[processingState]=VALID&include=preReleaseVersion&limit=200`,
    },
    input.secrets,
    'apple',
    'apple.list_builds',
  );
  const matches = dataArray(listed.body).flatMap((build) => {
    const preId = relationshipId(build, 'preReleaseVersion');
    const included = preId ? includedResource(listed.body, 'preReleaseVersions', preId) : undefined;
    const preVersion =
      (included ? stringField(attributesOf(included), 'version') : undefined) ??
      stringField(attributesOf(build), 'version');
    if (preVersion !== version) {
      return [];
    }
    return [
      {
        id: resourceId(build),
        uploaded: stringField(attributesOf(build), 'uploadedDate') ?? '',
      },
    ];
  });
  matches.sort((left, right) => (left.uploaded < right.uploaded ? 1 : -1));
  return matches[0]?.id;
}

async function submitReview(
  input: AppleSubmitInput,
  book: StepBook,
  appId: string,
  versionId: string,
): Promise<void> {
  if (recall(book, 'apple.review_submit')) {
    return;
  }
  const submissionId = await ensureReviewSubmission(input, book, appId, versionId);
  if (recall(book, 'apple.review_submit')) {
    return;
  }
  await ensureReviewItem(input, book, submissionId, versionId);
  await sendJson(
    input.http,
    {
      method: 'PATCH',
      url: `${API}/v1/reviewSubmissions/${submissionId}`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          type: 'reviewSubmissions',
          id: submissionId,
          attributes: { submitted: true },
        },
      }),
    },
    input.secrets,
    'apple',
    'apple.review_submit',
  );
  remember(book, 'apple.review_submit', submissionId, { versionId });
}

async function ensureReviewSubmission(
  input: AppleSubmitInput,
  book: StepBook,
  appId: string,
  versionId: string,
): Promise<string> {
  const saved = recall(book, 'apple.review_submission');
  if (saved) {
    return saved.resourceId;
  }
  const adopted = await findSubmissionForVersion(input, appId, versionId);
  if (adopted) {
    remember(book, 'apple.review_submission', adopted, { versionId, adopted: true });
    if (await submissionAlreadySent(input, adopted)) {
      remember(book, 'apple.review_submit', adopted, { versionId, adopted: true });
    }
    return adopted;
  }
  const created = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/v1/reviewSubmissions`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          type: 'reviewSubmissions',
          attributes: { platform: 'IOS' },
          relationships: { app: { data: { type: 'apps', id: appId } } },
        },
      }),
    },
    input.secrets,
    'apple',
    'apple.review_submission',
  );
  const resource = dataObject(created.body);
  const id = resource ? resourceId(resource) : appId;
  remember(book, 'apple.review_submission', id, { versionId });
  return id;
}

async function findSubmissionForVersion(
  input: AppleSubmitInput,
  appId: string,
  versionId: string,
): Promise<string | undefined> {
  const listed = await sendJson(
    input.http,
    {
      method: 'GET',
      url: `${API}/v1/apps/${appId}/reviewSubmissions?filter[platform]=IOS&limit=20`,
    },
    input.secrets,
    'apple',
    'apple.list_review_submissions',
  );
  for (const submission of dataArray(listed.body)) {
    const id = resourceId(submission);
    const items = await sendJson(
      input.http,
      { method: 'GET', url: `${API}/v1/reviewSubmissions/${id}/items?limit=20` },
      input.secrets,
      'apple',
      'apple.list_review_items',
    );
    const match = dataArray(items.body).some(
      (item) => relationshipId(item, 'appStoreVersion') === versionId,
    );
    if (match) {
      return id;
    }
  }
  return undefined;
}

async function submissionAlreadySent(
  input: AppleSubmitInput,
  submissionId: string,
): Promise<boolean> {
  const response = await sendJson(
    input.http,
    { method: 'GET', url: `${API}/v1/reviewSubmissions/${submissionId}` },
    input.secrets,
    'apple',
    'apple.read_review_submission',
  );
  const resource = dataObject(response.body);
  if (!resource) {
    return false;
  }
  const attributes = attributesOf(resource);
  if (attributes.submitted === true) {
    return true;
  }
  const state = stringField(attributes, 'state');
  return state === 'WAITING_FOR_REVIEW' || state === 'IN_REVIEW' || state === 'COMPLETE';
}

async function ensureReviewItem(
  input: AppleSubmitInput,
  book: StepBook,
  submissionId: string,
  versionId: string,
): Promise<void> {
  if (recall(book, 'apple.review_submit') || recall(book, 'apple.review_item')) {
    return;
  }
  const created = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${API}/v1/reviewSubmissionItems`,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          type: 'reviewSubmissionItems',
          relationships: {
            reviewSubmission: { data: { type: 'reviewSubmissions', id: submissionId } },
            appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
          },
        },
      }),
    },
    input.secrets,
    'apple',
    'apple.review_item',
  );
  const resource = dataObject(created.body);
  remember(book, 'apple.review_item', resource ? resourceId(resource) : submissionId, {
    versionId,
  });
}

function rememberReviewIfPresent(book: StepBook, version: Record<string, unknown>): void {
  const id = relationshipId(version, 'reviewSubmission');
  if (id && !recall(book, 'apple.review_submission')) {
    remember(book, 'apple.review_submission', id, { adopted: true });
  }
}

async function writeReviewDetail(
  input: AppleSubmitInput,
  book: StepBook,
  versionId: string,
  manual: ManualStep[],
): Promise<void> {
  if (recall(book, 'apple.review_detail')) {
    pushDemoPasswordStep(input.manifest, manual);
    return;
  }
  const contact = readReviewContact(input.manifest);
  if (!contact?.name?.trim() || !contact.email?.trim() || !contact.phone?.trim()) {
    manual.push({
      title: 'metadata.required.missing',
      detail:
        'Apple review contact name, email, and phone were not on the packet. Nothing was posted to appStoreReviewDetails.',
    });
    return;
  }
  const attributes = reviewDetailAttributes(contact);
  const existingId = await readReviewDetailId(input, versionId);
  if (existingId) {
    await sendJson(
      input.http,
      {
        method: 'PATCH',
        url: `${API}/v1/appStoreReviewDetails/${existingId}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: { type: 'appStoreReviewDetails', id: existingId, attributes },
        }),
      },
      input.secrets,
      'apple',
      'apple.review_detail',
    );
    remember(book, 'apple.review_detail', existingId, { versionId });
  } else {
    const created = await sendJson(
      input.http,
      {
        method: 'POST',
        url: `${API}/v1/appStoreReviewDetails`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            type: 'appStoreReviewDetails',
            attributes,
            relationships: {
              appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
            },
          },
        }),
      },
      input.secrets,
      'apple',
      'apple.review_detail',
    );
    const resource = dataObject(created.body);
    remember(book, 'apple.review_detail', resource ? resourceId(resource) : versionId, {
      versionId,
    });
  }
  pushDemoPasswordStep(input.manifest, manual);
}

async function readReviewDetailId(
  input: AppleSubmitInput,
  versionId: string,
): Promise<string | undefined> {
  try {
    const current = await sendJson(
      input.http,
      {
        method: 'GET',
        url: `${API}/v1/appStoreVersions/${versionId}/appStoreReviewDetail`,
      },
      input.secrets,
      'apple',
      'apple.review_detail_read',
    );
    const resource = dataObject(current.body);
    return resource ? resourceId(resource) : undefined;
  } catch (error) {
    if (error instanceof StoreCallError && error.status === 404) {
      return undefined;
    }
    throw error;
  }
}

function reviewDetailAttributes(contact: StoredReviewContact): Record<string, unknown> {
  const { contactFirstName, contactLastName } = splitContactName(contact.name);
  const attributes: Record<string, unknown> = {
    contactFirstName,
    contactLastName,
    contactEmail: contact.email.trim(),
    contactPhone: contact.phone.trim(),
  };
  if (contact.notes?.trim()) {
    attributes.notes = contact.notes.trim();
  }
  if (contact.username?.trim()) {
    attributes.demoAccountRequired = true;
    attributes.demoAccountName = contact.username.trim();
  }
  return attributes;
}

function splitContactName(name: string): { contactFirstName: string; contactLastName: string } {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  const contactFirstName = parts[0] ?? name.trim();
  const contactLastName = parts.length > 1 ? parts.slice(1).join(' ') : contactFirstName;
  return { contactFirstName, contactLastName };
}

type StoredReviewContact = {
  name: string;
  email: string;
  phone: string;
  notes?: string;
  username?: string;
};

function readReviewContact(manifest: PacketManifest): StoredReviewContact | undefined {
  const file = path.join(packetDir(manifest.id), 'review-contact.json');
  if (existsSync(file)) {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoredReviewContact>;
    return {
      name: parsed.name ?? '',
      email: parsed.email ?? '',
      phone: parsed.phone ?? '',
      ...(parsed.notes ? { notes: parsed.notes } : {}),
      ...(parsed.username ? { username: parsed.username } : {}),
    };
  }
  return fromManifestReview(manifest.review);
}

function fromManifestReview(review: PacketReview | undefined): StoredReviewContact | undefined {
  if (!review) {
    return undefined;
  }
  return {
    name: review.name,
    email: review.email,
    phone: review.phone,
    ...(review.notes ? { notes: review.notes } : {}),
    ...(review.demoUsername ? { username: review.demoUsername } : {}),
  };
}

function pushDemoPasswordStep(manifest: PacketManifest, manual: ManualStep[]): void {
  if (!manifest.requiresLogin && !manifest.review?.demoUsername) {
    return;
  }
  if (manual.some((step) => step.title === 'review.demo_password.paste')) {
    return;
  }
  const username = manifest.review?.demoUsername;
  manual.push({
    title: 'review.demo_password.paste',
    detail: username
      ? `Paste the demo password for ${username} in App Store Connect. The packet stores it as [redacted] and the review-detail request does not include it.`
      : 'Paste the demo password in App Store Connect. The packet stores it as [redacted] and the review-detail request does not include it.',
  });
}

function privacyChecklist(manifest: PacketManifest): ManualStep {
  if (manifest.privacy.appleAttestation?.entered) {
    return {
      title: 'privacy.answers.checklist',
      detail:
        'The Apple privacy nutrition label is an attestation. The tool did not read the label back and did not write the label.',
    };
  }
  return {
    title: 'privacy.answers.checklist',
    detail:
      'Apple privacy nutrition labels were not written. No public write endpoint was verified. File the packet appleSheet in App Store Connect.',
  };
}

function localizationAttributes(
  fields: Record<string, string>,
  locale: string,
  includeLocale: boolean,
): Record<string, string> {
  const attributes: Record<string, string> = {};
  if (includeLocale) {
    attributes.locale = locale;
  }
  const names = [
    'description',
    'keywords',
    'promotionalText',
    'whatsNew',
    'supportUrl',
    'marketingUrl',
  ] as const;
  for (const name of names) {
    const value = fields[name]?.trim();
    if (value) {
      attributes[name] = value;
    }
  }
  return attributes;
}

/**
 * Adapter choice for ScreenshotDisplayType. Apple's screenshot specifications
 * page lists pixel sizes and does not name these enum values. Do not treat
 * this function as a confirmed pixel-to-enum map.
 */
export function appleScreenshotDisplayType(slot: Asset['slot']): string {
  if (slot === 'apple.ipad') {
    return IPAD_DISPLAY;
  }
  return IPHONE_DISPLAY;
}

function deliveryState(resource: Record<string, unknown>): string | undefined {
  const delivery = attributesOf(resource).assetDeliveryState;
  if (!delivery || typeof delivery !== 'object') {
    return undefined;
  }
  return stringField(delivery as Record<string, unknown>, 'state');
}

function versionState(resource: Record<string, unknown>): string | undefined {
  const attributes = attributesOf(resource);
  return stringField(attributes, 'appVersionState') ?? stringField(attributes, 'appStoreState');
}

function releaseType(release: 'manual' | 'automatic'): 'MANUAL' | 'AFTER_APPROVAL' {
  return release === 'automatic' ? 'AFTER_APPROVAL' : 'MANUAL';
}

function resourceId(resource: Record<string, unknown>): string {
  const id = resource.id;
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('App Store Connect resource is missing an id');
  }
  return id;
}

function resolveAsset(manifest: PacketManifest, asset: Asset): string {
  if (path.isAbsolute(asset.path)) {
    return asset.path;
  }
  return path.join(packetDir(manifest.id), asset.path);
}

function identityString(manifest: PacketManifest, field: 'bundleId' | 'version'): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  const record = identity as { version?: string; ios?: { bundleId?: string } };
  if (field === 'version') {
    return record.version ?? '';
  }
  return record.ios?.bundleId ?? '';
}

function primaryFields(
  manifest: PacketManifest,
  store: 'apple' | 'google',
): Record<string, string> {
  const locales = manifest.metadata[store] ?? {};
  const first = manifest.locales[0];
  return (first ? locales[first] : undefined) ?? Object.values(locales)[0] ?? {};
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'App Store Connect request failed';
}
