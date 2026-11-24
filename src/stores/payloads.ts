import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type Asset, type PacketManifest, type Store, sha256 } from '../domain.js';
import { packetDir } from '../home.js';
import { playCsvIsImportable } from '../privacy/project.js';

const IPHONE_DISPLAY = 'APP_IPHONE_61';
const IPAD_DISPLAY = 'APP_IPAD_PRO_3GEN_129';

/** Adapter choice. Not a confirmed pixel-to-enum map. See the Apple row in GAPS.md. */
export function appleScreenshotDisplayType(slot: Asset['slot']): string {
  if (slot === 'apple.ipad') {
    return IPAD_DISPLAY;
  }
  return IPHONE_DISPLAY;
}

export const PLACEHOLDER = {
  appId: '{appId}',
  versionId: '{versionId}',
  localizationId: '{localizationId}',
  appInfoId: '{appInfoId}',
  screenshotSetId: '{screenshotSetId}',
  screenshotId: '{screenshotId}',
  buildId: '{buildId}',
  reviewSubmissionId: '{reviewSubmissionId}',
  reviewDetailId: '{reviewDetailId}',
  editId: '{editId}',
} as const;

export type DryRunRequest = {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  url: string;
  note: string;
  body?: string;
  /** SHA-256 of a binary body. The bytes stay out of the dry-run response. */
  bodySha256?: string;
};

const APPLE = 'https://api.appstoreconnect.apple.com';
const PLAY = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const PLAY_UPLOAD =
  'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications';

export function appleReleaseType(release: 'manual' | 'automatic'): 'MANUAL' | 'AFTER_APPROVAL' {
  return release === 'automatic' ? 'AFTER_APPROVAL' : 'MANUAL';
}

export function appleVersionCreateBody(input: {
  version: string;
  release: 'manual' | 'automatic';
  appId: string;
}): string {
  return JSON.stringify({
    data: {
      type: 'appStoreVersions',
      attributes: {
        platform: 'IOS',
        versionString: input.version,
        releaseType: appleReleaseType(input.release),
      },
      relationships: { app: { data: { type: 'apps', id: input.appId } } },
    },
  });
}

export function appleVersionMetaAttributes(
  manifest: PacketManifest,
  release: 'manual' | 'automatic',
): Record<string, string> {
  const fields = primaryFields(manifest, 'apple');
  const attributes: Record<string, string> = { releaseType: appleReleaseType(release) };
  if (fields.copyright?.trim()) {
    attributes.copyright = fields.copyright.trim();
  }
  return attributes;
}

export function appleVersionMetaBody(
  versionId: string,
  attributes: Record<string, string>,
): string {
  return JSON.stringify({
    data: { type: 'appStoreVersions', id: versionId, attributes },
  });
}

export function appleLocalizationAttributes(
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

export function appleLocalizationCreateBody(
  attributes: Record<string, string>,
  versionId: string,
): string {
  return JSON.stringify({
    data: {
      type: 'appStoreVersionLocalizations',
      attributes,
      relationships: {
        appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
      },
    },
  });
}

export function appleLocalizationPatchBody(id: string, attributes: Record<string, string>): string {
  return JSON.stringify({
    data: { type: 'appStoreVersionLocalizations', id, attributes },
  });
}

export function appleAppInfoAttributes(fields: Record<string, string>): Record<string, string> {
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
  return attributes;
}

export function appleAppInfoCreateBody(
  attributes: Record<string, string>,
  locale: string,
  appInfoId: string,
): string {
  return JSON.stringify({
    data: {
      type: 'appInfoLocalizations',
      attributes: { ...attributes, locale },
      relationships: { appInfo: { data: { type: 'appInfos', id: appInfoId } } },
    },
  });
}

export function appleAppInfoPatchBody(id: string, attributes: Record<string, string>): string {
  return JSON.stringify({
    data: { type: 'appInfoLocalizations', id, attributes },
  });
}

export function appleScreenshotSetBody(display: string, localizationId: string): string {
  return JSON.stringify({
    data: {
      type: 'appScreenshotSets',
      attributes: { screenshotDisplayType: display },
      relationships: {
        appStoreVersionLocalization: {
          data: { type: 'appStoreVersionLocalizations', id: localizationId },
        },
      },
    },
  });
}

export function appleScreenshotReserveBody(
  fileName: string,
  fileSize: number,
  setId: string,
): string {
  return JSON.stringify({
    data: {
      type: 'appScreenshots',
      attributes: { fileName, fileSize },
      relationships: {
        appScreenshotSet: { data: { type: 'appScreenshotSets', id: setId } },
      },
    },
  });
}

export function appleScreenshotCommitBody(screenshotId: string, checksum: string): string {
  return JSON.stringify({
    data: {
      type: 'appScreenshots',
      id: screenshotId,
      attributes: { uploaded: true, sourceFileChecksum: checksum },
    },
  });
}

export function appleAttachBuildBody(versionId: string, buildId: string): string {
  return JSON.stringify({
    data: {
      type: 'appStoreVersions',
      id: versionId,
      relationships: { build: { data: { type: 'builds', id: buildId } } },
    },
  });
}

export function appleReviewSubmissionBody(appId: string): string {
  return JSON.stringify({
    data: {
      type: 'reviewSubmissions',
      attributes: { platform: 'IOS' },
      relationships: { app: { data: { type: 'apps', id: appId } } },
    },
  });
}

export function appleReviewItemBody(submissionId: string, versionId: string): string {
  return JSON.stringify({
    data: {
      type: 'reviewSubmissionItems',
      relationships: {
        reviewSubmission: { data: { type: 'reviewSubmissions', id: submissionId } },
        appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
      },
    },
  });
}

export function appleReviewSubmitBody(submissionId: string): string {
  return JSON.stringify({
    data: {
      type: 'reviewSubmissions',
      id: submissionId,
      attributes: { submitted: true },
    },
  });
}

export function appleReviewDetailAttributes(contact: {
  name: string;
  email: string;
  phone: string;
  notes?: string;
  username?: string;
}): Record<string, unknown> {
  const parts = contact.name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  const contactFirstName = parts[0] ?? contact.name.trim();
  const contactLastName = parts.length > 1 ? parts.slice(1).join(' ') : contactFirstName;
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

export function appleReviewDetailCreateBody(
  attributes: Record<string, unknown>,
  versionId: string,
): string {
  return JSON.stringify({
    data: {
      type: 'appStoreReviewDetails',
      attributes,
      relationships: {
        appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } },
      },
    },
  });
}

export function appleReviewDetailPatchBody(
  id: string,
  attributes: Record<string, unknown>,
): string {
  return JSON.stringify({
    data: { type: 'appStoreReviewDetails', id, attributes },
  });
}

export function playEditBody(): string {
  return '{}';
}

export function playListingBody(locale: string, fields: Record<string, string>): string {
  return JSON.stringify({
    language: locale,
    title: fields.title ?? '',
    fullDescription: fields.fullDescription ?? fields.description ?? '',
    shortDescription: fields.shortDescription ?? '',
  });
}

export function playTrackBody(input: {
  track: string;
  version: string;
  versionCode: string;
  release: 'manual' | 'automatic';
  releases: unknown[];
  notes: Array<{ language: string; text: string }>;
}): string {
  const status = input.release === 'automatic' ? 'completed' : 'draft';
  const releases = [
    ...input.releases,
    {
      name: input.version,
      versionCodes: [input.versionCode],
      status,
      ...(input.notes.length > 0 ? { releaseNotes: input.notes } : {}),
    },
  ];
  return JSON.stringify({ track: input.track, releases });
}

export function playDataSafetyBody(labels: string): string {
  return JSON.stringify({ safetyLabels: labels });
}

export function playReleaseNotes(
  manifest: PacketManifest,
): Array<{ language: string; text: string }> {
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

export function md5Hex(bytes: Buffer): string {
  return createHash('md5').update(bytes).digest('hex');
}

export function binarySlice(bytes: Buffer, offset: number, length: number): Buffer {
  return bytes.subarray(offset, offset + length);
}

export function readReviewContact(manifest: PacketManifest):
  | {
      name: string;
      email: string;
      phone: string;
      notes?: string;
      username?: string;
    }
  | undefined {
  const file = path.join(packetDir(manifest.id), 'review-contact.json');
  if (existsSync(file)) {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      name?: string;
      email?: string;
      phone?: string;
      notes?: string;
      username?: string;
    };
    return {
      name: parsed.name ?? '',
      email: parsed.email ?? '',
      phone: parsed.phone ?? '',
      ...(parsed.notes ? { notes: parsed.notes } : {}),
      ...(parsed.username ? { username: parsed.username } : {}),
    };
  }
  const review = manifest.review;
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

export function dryRunRequests(
  manifest: PacketManifest,
  store: Store,
  options: {
    release: 'manual' | 'automatic';
    playVersionCode?: number;
    playTrack?: string;
    playBundlePath?: string;
  },
): DryRunRequest[] {
  if (store === 'apple') {
    return appleDryRun(manifest, options.release);
  }
  return playDryRun(manifest, options);
}

function appleDryRun(manifest: PacketManifest, release: 'manual' | 'automatic'): DryRunRequest[] {
  const version = identityVersion(manifest);
  const bundle = identityString(manifest, 'bundleId');
  const requests: DryRunRequest[] = [
    {
      method: 'GET',
      url: `${APPLE}/v1/apps?filter[bundleId]=${encodeURIComponent(bundle)}&limit=5`,
      note: 'Read the existing app record. Creating the record stays manual until POST /v1/apps is verified.',
    },
    {
      method: 'POST',
      url: `${APPLE}/v1/appStoreVersions`,
      note: 'Create the version when none exists for this marketing version.',
      body: appleVersionCreateBody({
        version,
        release,
        appId: PLACEHOLDER.appId,
      }),
    },
    {
      method: 'PATCH',
      url: `${APPLE}/v1/appStoreVersions/${PLACEHOLDER.versionId}`,
      note: 'Release type and copyright.',
      body: appleVersionMetaBody(
        PLACEHOLDER.versionId,
        appleVersionMetaAttributes(manifest, release),
      ),
    },
  ];
  const locales = manifest.metadata.apple ?? {};
  for (const [locale, fields] of Object.entries(locales)) {
    const attributes = appleLocalizationAttributes(fields, locale, true);
    requests.push({
      method: 'POST',
      url: `${APPLE}/v1/appStoreVersionLocalizations`,
      note: `Version localization ${locale}. A localization that already exists is patched with the same attributes minus locale.`,
      body: appleLocalizationCreateBody(attributes, PLACEHOLDER.versionId),
    });
  }
  for (const [locale, fields] of Object.entries(locales)) {
    const info = appleAppInfoAttributes(fields);
    if (Object.keys(info).length > 0) {
      requests.push({
        method: 'POST',
        url: `${APPLE}/v1/appInfoLocalizations`,
        note: `App info localization ${locale}.`,
        body: appleAppInfoCreateBody(info, locale, PLACEHOLDER.appInfoId),
      });
    }
  }
  const contact = readReviewContact(manifest);
  if (contact?.name?.trim() && contact.email?.trim() && contact.phone?.trim()) {
    requests.push({
      method: 'POST',
      url: `${APPLE}/v1/appStoreReviewDetails`,
      note: 'Review contact. The demo password is not in this body.',
      body: appleReviewDetailCreateBody(
        appleReviewDetailAttributes(contact),
        PLACEHOLDER.versionId,
      ),
    });
  }
  const shots = manifest.assets.filter(
    (asset) => asset.slot === 'apple.iphone' || asset.slot === 'apple.ipad',
  );
  const byLocale = new Map<string, Asset[]>();
  for (const asset of shots) {
    const group = byLocale.get(asset.locale) ?? [];
    group.push(asset);
    byLocale.set(asset.locale, group);
  }
  for (const [locale, group] of byLocale) {
    const displays = new Set(group.map((asset) => appleScreenshotDisplayType(asset.slot)));
    for (const display of displays) {
      requests.push({
        method: 'POST',
        url: `${APPLE}/v1/appScreenshotSets`,
        note: `Screenshot set ${locale} ${display}.`,
        body: appleScreenshotSetBody(display, PLACEHOLDER.localizationId),
      });
      for (const asset of group) {
        if (appleScreenshotDisplayType(asset.slot) !== display) {
          continue;
        }
        const bytes = readAsset(manifest, asset);
        const fileName = `${asset.sha256}.${asset.format === 'jpeg' ? 'jpg' : 'png'}`;
        requests.push({
          method: 'POST',
          url: `${APPLE}/v1/appScreenshots`,
          note: `Reserve ${fileName}.`,
          body: appleScreenshotReserveBody(fileName, bytes.length, PLACEHOLDER.screenshotSetId),
        });
        requests.push({
          method: 'PUT',
          url: '{uploadUrl}',
          note: 'Screenshot bytes. Apple returns uploadUrl on the reservation. bodySha256 is that PUT body.',
          bodySha256: sha256(binarySlice(bytes, 0, bytes.length)),
        });
        requests.push({
          method: 'PATCH',
          url: `${APPLE}/v1/appScreenshots/${PLACEHOLDER.screenshotId}`,
          note: `Commit ${fileName}.`,
          body: appleScreenshotCommitBody(PLACEHOLDER.screenshotId, md5Hex(bytes)),
        });
      }
    }
  }
  requests.push({
    method: 'PATCH',
    url: `${APPLE}/v1/appStoreVersions/${PLACEHOLDER.versionId}`,
    note: 'Attach the processed build the user already uploaded.',
    body: appleAttachBuildBody(PLACEHOLDER.versionId, PLACEHOLDER.buildId),
  });
  requests.push({
    method: 'POST',
    url: `${APPLE}/v1/reviewSubmissions`,
    note: 'Open a review submission.',
    body: appleReviewSubmissionBody(PLACEHOLDER.appId),
  });
  requests.push({
    method: 'POST',
    url: `${APPLE}/v1/reviewSubmissionItems`,
    note: 'Add the version to the review submission.',
    body: appleReviewItemBody(PLACEHOLDER.reviewSubmissionId, PLACEHOLDER.versionId),
  });
  requests.push({
    method: 'PATCH',
    url: `${APPLE}/v1/reviewSubmissions/${PLACEHOLDER.reviewSubmissionId}`,
    note: 'Submit the review.',
    body: appleReviewSubmitBody(PLACEHOLDER.reviewSubmissionId),
  });
  return requests;
}

function playDryRun(
  manifest: PacketManifest,
  options: {
    release: 'manual' | 'automatic';
    playVersionCode?: number;
    playTrack?: string;
    playBundlePath?: string;
  },
): DryRunRequest[] {
  const applicationId = identityString(manifest, 'applicationId');
  const encoded = encodeURIComponent(applicationId);
  const requests: DryRunRequest[] = [
    {
      method: 'POST',
      url: `${PLAY}/${encoded}/edits`,
      note: 'Opens an edit. The first binary must already exist in the console.',
      body: playEditBody(),
    },
  ];
  const locales = manifest.metadata.google ?? {};
  for (const [locale, fields] of Object.entries(locales)) {
    requests.push({
      method: 'PUT',
      url: `${PLAY}/${encoded}/edits/${PLACEHOLDER.editId}/listings/${encodeURIComponent(locale)}`,
      note: 'Title, short description, and full description.',
      body: playListingBody(locale, fields),
    });
  }
  const groups = new Map<string, Asset[]>();
  for (const asset of manifest.assets) {
    const imageType = playImageType(asset.slot);
    if (!imageType) {
      continue;
    }
    const key = `${asset.locale}:${imageType}`;
    const group = groups.get(key) ?? [];
    group.push(asset);
    groups.set(key, group);
  }
  for (const [key, assets] of groups) {
    const splitAt = key.indexOf(':');
    const locale = key.slice(0, splitAt);
    const imageType = key.slice(splitAt + 1);
    requests.push({
      method: 'DELETE',
      url: `${PLAY}/${encoded}/edits/${PLACEHOLDER.editId}/listings/${encodeURIComponent(locale)}/${imageType}`,
      note: `Remove existing ${imageType} images for ${locale} before upload.`,
    });
    for (const asset of assets) {
      const bytes = readAsset(manifest, asset);
      requests.push({
        method: 'POST',
        url: `${PLAY_UPLOAD}/${encoded}/edits/${PLACEHOLDER.editId}/listings/${encodeURIComponent(locale)}/${imageType}`,
        note: `${imageType} bytes. bodySha256 is the live request body.`,
        bodySha256: sha256(bytes),
      });
    }
  }
  if (options.playBundlePath) {
    const bytes = readFileSync(options.playBundlePath);
    requests.push({
      method: 'POST',
      url: `${PLAY_UPLOAD}/${encoded}/edits/${PLACEHOLDER.editId}/bundles`,
      note: 'Bytes of the .aab the user already built. This tool does not compile one.',
      bodySha256: sha256(bytes),
    });
  }
  if (options.playVersionCode !== undefined) {
    const track = options.playTrack?.trim() || 'production';
    requests.push({
      method: 'PUT',
      url: `${PLAY}/${encoded}/edits/${PLACEHOLDER.editId}/tracks/${encodeURIComponent(track)}`,
      note: 'Track update. Existing releases are kept.',
      body: playTrackBody({
        track,
        version: identityVersion(manifest),
        versionCode: String(options.playVersionCode),
        release: options.release,
        releases: [],
        notes: playReleaseNotes(manifest),
      }),
    });
  }
  requests.push({
    method: 'POST',
    url: `${PLAY}/${encoded}/edits/${PLACEHOLDER.editId}:validate`,
    note: 'Validate the edit.',
    body: playEditBody(),
  });
  requests.push({
    method: 'POST',
    url: `${PLAY}/${encoded}/edits/${PLACEHOLDER.editId}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`,
    note: 'Commit the edit.',
  });
  const csv = manifest.privacy.playCsv;
  if (manifest.privacy.confirmed && playCsvIsImportable(csv)) {
    const rows = csv
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
    requests.push({
      method: 'POST',
      url: `${PLAY}/${encoded}/dataSafety`,
      note: 'Data safety labels. Sent only when the CSV is importable.',
      body: playDataSafetyBody(rows.join('\n')),
    });
  }
  return requests;
}

function playImageType(slot: Asset['slot']): string | undefined {
  if (slot === 'play.phone') {
    return 'phoneScreenshots';
  }
  if (slot === 'play.tablet7') {
    return 'sevenInchScreenshots';
  }
  if (slot === 'play.tablet10') {
    return 'tenInchScreenshots';
  }
  if (slot === 'play.feature_graphic') {
    return 'featureGraphic';
  }
  if (slot === 'play.icon') {
    return 'icon';
  }
  return undefined;
}

function primaryFields(
  manifest: PacketManifest,
  store: 'apple' | 'google',
): Record<string, string> {
  const locales = manifest.metadata[store] ?? {};
  const first = manifest.locales[0];
  return (first ? locales[first] : undefined) ?? Object.values(locales)[0] ?? {};
}

function identityVersion(manifest: PacketManifest): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  return (identity as { version?: string }).version ?? '';
}

function identityString(manifest: PacketManifest, field: 'bundleId' | 'applicationId'): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  const record = identity as {
    ios?: { bundleId?: string };
    android?: { applicationId?: string };
  };
  if (field === 'bundleId') {
    return record.ios?.bundleId ?? '';
  }
  return record.android?.applicationId ?? '';
}

function readAsset(manifest: PacketManifest, asset: Asset): Buffer {
  const file = path.isAbsolute(asset.path)
    ? asset.path
    : path.join(packetDir(manifest.id), asset.path);
  return readFileSync(file);
}
