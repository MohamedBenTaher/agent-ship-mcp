import { listSubmitSteps } from '../db.js';
import type { InternalStatus, PacketManifest } from '../domain.js';
import { mapAppleState } from '../monitor/machine.js';
import {
  asRecord,
  attributesOf,
  dataObject,
  type HttpClient,
  sendJson,
  stringField,
} from './http.js';

const APPLE = 'https://api.appstoreconnect.apple.com';
const PLAY = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

export async function pollApple(input: {
  manifest: PacketManifest;
  http: HttpClient;
  secrets: string[];
}): Promise<{ raw: string; internal: InternalStatus } | undefined> {
  const version = listSubmitSteps(input.manifest.id, 'apple').find(
    (step) => step.operation === 'apple.ensure_version',
  );
  if (!version) {
    return undefined;
  }
  const response = await sendJson(
    input.http,
    { method: 'GET', url: `${APPLE}/v1/appStoreVersions/${version.resourceId}` },
    input.secrets,
    'apple',
    'apple.poll_version',
  );
  const resource = dataObject(response.body);
  const attributes = resource ? attributesOf(resource) : {};
  const raw =
    stringField(attributes, 'appVersionState') ??
    stringField(attributes, 'appStoreState') ??
    'unknown';
  return { raw, internal: mapAppleState(raw) };
}

export async function pollPlay(input: {
  manifest: PacketManifest;
  http: HttpClient;
  secrets: string[];
}): Promise<{ raw: string; internal: InternalStatus } | undefined> {
  const steps = listSubmitSteps(input.manifest.id, 'google');
  const commit = steps.find((step) => step.operation === 'google.commit');
  if (!commit) {
    return undefined;
  }
  const detail = asRecord(commit.detail) ?? {};
  const versionCode = detail.versionCode;
  const track = stringField(detail, 'track');
  const packageName = applicationId(input.manifest);
  if (typeof versionCode !== 'number' || !track || !packageName) {
    return { raw: 'committed', internal: 'submitted' };
  }
  const opened = await sendJson(
    input.http,
    {
      method: 'POST',
      url: `${PLAY}/${encodeURIComponent(packageName)}/edits`,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
    input.secrets,
    'google',
    'google.poll_edit',
  );
  const editId = stringField(asRecord(opened.body) ?? {}, 'id');
  if (!editId) {
    return { raw: 'committed', internal: 'submitted' };
  }
  try {
    const listed = await sendJson(
      input.http,
      {
        method: 'GET',
        url: `${PLAY}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}/tracks/${encodeURIComponent(track)}`,
      },
      input.secrets,
      'google',
      'google.poll_track',
    );
    const releases = asRecord(listed.body)?.releases;
    const raw = releaseStatus(releases, String(versionCode));
    return { raw, internal: mapPlayReleaseStatus(raw) };
  } finally {
    await sendJson(
      input.http,
      {
        method: 'DELETE',
        url: `${PLAY}/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(editId)}`,
      },
      input.secrets,
      'google',
      'google.poll_delete_edit',
    ).catch(() => undefined);
  }
}

export function mapPlayReleaseStatus(raw: string): InternalStatus {
  switch (raw) {
    case 'draft':
      return 'submitted';
    case 'inProgress':
      return 'approved';
    case 'halted':
      return 'needs_human';
    case 'completed':
      return 'released';
    case 'statusUnspecified':
      return 'unknown';
    default:
      return 'unknown';
  }
}

function releaseStatus(releases: unknown, versionCode: string): string {
  if (!Array.isArray(releases)) {
    return 'unknown';
  }
  for (const release of releases) {
    const record = asRecord(release);
    const codes = record?.versionCodes;
    if (!Array.isArray(codes) || !codes.map(String).includes(versionCode)) {
      continue;
    }
    return stringField(record ?? {}, 'status') ?? 'statusUnspecified';
  }
  return 'unknown';
}

function applicationId(manifest: PacketManifest): string {
  const identity = manifest.project.identity;
  if (!identity || typeof identity !== 'object') {
    return '';
  }
  return (identity as { android?: { applicationId?: string } }).android?.applicationId ?? '';
}
