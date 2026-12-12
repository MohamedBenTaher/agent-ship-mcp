import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  type Asset,
  blockers,
  canonicalize,
  type DataPractice,
  type Finding,
  finding,
  hashManifest,
  type MetadataDraft,
  type PacketManifest,
  type PacketReview,
  type PolicyAnswers,
  type Project,
  type ReviewContact,
  type Store,
  sha256,
} from '../domain.js';
import { packetDir } from '../home.js';
import { buildConsoleChecklist, cleanPolicyAnswers } from '../policy/checklist.js';
import { preflight } from '../preflight/run.js';
import { projectPrivacy } from '../privacy/project.js';
import { loadSnapshot } from '../snapshot.js';
import { assertAssetBytes, PacketIntegrityError, readDiskManifest } from './integrity.js';

const require = createRequire(import.meta.url);

export type SealInput = {
  project: Project;
  projectKey: string;
  stores: Store[];
  locales: string[];
  drafts: MetadataDraft[];
  assets: Asset[];
  captures?: Array<{ id: string; locale: string; sourcePath: string }>;
  confirmCopy: boolean;
  confirmPrivacy: boolean;
  requiresLogin: boolean;
  reviewContact?: ReviewContact;
  demoAccount?: { username: string; password: string };
  acknowledgeWarningIds?: string[];
  confirmedLocales?: string[];
  /** True only after the human has entered the Apple nutrition label in App Store Connect. */
  privacyAnswersEntered?: boolean;
  policyAnswers?: PolicyAnswers;
  parent?: PacketManifest;
  practices?: DataPractice[];
  encryptionInTransit?: boolean;
  deletionMechanism?: boolean;
  /** Picked creative variant per slot:locale (record_creative_pick). */
  creativePicks?: Record<string, string>;
};

/** Picked variant per creative slot:locale; defaults to variant 'a' when present. */
function resolveCreativePicks(
  assets: Asset[],
  requested: Record<string, string> | undefined,
): Record<string, string> {
  const picks: Record<string, string> = {};
  const groups = new Map<string, string[]>();
  for (const asset of assets) {
    if (
      !asset.variant ||
      (asset.slot !== 'apple.product_page_header' && asset.slot !== 'apple.search_results')
    ) {
      continue;
    }
    const key = `${asset.slot}:${asset.locale}`;
    const list = groups.get(key) ?? [];
    list.push(asset.variant);
    groups.set(key, list);
  }
  for (const [key, variants] of groups) {
    const wanted = requested?.[key];
    picks[key] =
      wanted && variants.includes(wanted)
        ? wanted
        : variants.includes('a')
          ? 'a'
          : (variants.sort()[0] ?? 'a');
  }
  return picks;
}

export async function sealPacket(input: SealInput): Promise<{
  manifest: PacketManifest;
  dir: string;
  findings: Finding[];
}> {
  const findings: Finding[] = [];
  if (!input.confirmCopy || !input.confirmPrivacy) {
    findings.push({
      id: 'packet.confirm.missing',
      severity: 'blocker',
      store: 'project',
      stage: 'submit',
      message: 'Copy and privacy must be confirmed by the user before a packet is written.',
      fix: 'Show the drafts and set confirmCopy and confirmPrivacy only after the user agrees.',
    });
  }
  const privacy = projectPrivacy({
    practices: input.practices ?? [],
    encryptionInTransit: input.encryptionInTransit,
    deletionMechanism: input.deletionMechanism,
  });
  findings.push(...privacy.findings);
  const customAssets = await applyCustomAssets(input);
  findings.push(...customAssets.findings);
  const assets = customAssets.assets;
  const drafts = applyMetadataOverrides(input.project, input.drafts);
  const checked = await preflight({
    project: input.project,
    stores: input.stores,
    locales: input.locales,
    drafts,
    assets,
    requiresLogin: input.requiresLogin,
    demoAccount: input.demoAccount,
    confirmedLocales: input.confirmedLocales,
    acknowledgedWarningIds: input.acknowledgeWarningIds,
  });
  findings.push(...checked.findings);
  findings.push(...reviewContactFindings(input.stores, input.reviewContact));
  const policyAnswers = cleanPolicyAnswers(input.policyAnswers ?? input.parent?.policyAnswers);
  const snapshot = loadSnapshot();
  const version = packageVersion();
  const renderer = rendererVersions();
  const metadata = nestMetadata(drafts);
  const relativeAssets = assets.map((asset) => ({
    ...asset,
    path: `assets/${asset.slot.replace('.', '-')}-${asset.locale}-${asset.sha256.slice(0, 8)}.png`,
  }));
  const creativePicks = resolveCreativePicks(assets, input.creativePicks);
  const preparedCaptures = prepareCaptures(input.captures ?? []);
  const manifestWithoutHash: PacketManifest = {
    id: '',
    schemaVersion: 'agentship.packet.v1',
    parentId: input.parent?.id,
    revision: input.parent ? input.parent.revision + 1 : 1,
    createdAt: '',
    snapshotVersion: snapshot.snapshot_version,
    toolVersion: version,
    renderer,
    project: publicProject(input.project),
    stores: input.stores,
    locales: input.locales,
    tokensHash: designHash(input.project),
    metadata,
    assets: relativeAssets,
    captures: preparedCaptures.map((capture) => ({
      id: capture.id,
      locale: capture.locale,
      path: capture.path,
      sha256: capture.sha256,
    })),
    ...(Object.keys(creativePicks).length > 0 ? { creativePicks } : {}),
    review: packetReview(input.reviewContact, input.demoAccount?.username),
    ...(policyAnswers ? { policyAnswers } : {}),
    consoleChecklist: buildConsoleChecklist(input.stores, policyAnswers),
    privacy: privacyBlock(input, privacy),
    preflight: [],
    acknowledgedWarningIds: input.acknowledgeWarningIds ?? [],
    requiresLogin: input.requiresLogin,
    submittable: false,
    stage: 'draft',
  };
  const unconfirmedLocale = findings.some((item) => item.id === 'locale.draft_translation');
  const submittable =
    input.confirmCopy &&
    input.confirmPrivacy &&
    blockers(findings).length === 0 &&
    !unconfirmedLocale;
  manifestWithoutHash.submittable = submittable;
  manifestWithoutHash.stage = submittable ? 'sealed' : 'draft';
  manifestWithoutHash.preflight = findings;
  const id = hashManifest(manifestWithoutHash);
  const createdAt = new Date().toISOString();
  const manifest: PacketManifest = { ...manifestWithoutHash, id, createdAt };
  const dir = packetDir(id);
  const existing = readDiskManifest(id);
  if (existing && hashManifest(existing) !== id) {
    throw new PacketIntegrityError(
      'packet.not_immutable',
      id,
      'already has files with different content and was not overwritten',
    );
  }
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  mkdirSync(path.join(dir, 'captures'), { recursive: true });
  restrictMode(dir, 0o700);
  restrictMode(path.join(dir, 'assets'), 0o700);
  restrictMode(path.join(dir, 'captures'), 0o700);
  for (const capture of preparedCaptures) {
    const target = path.join(dir, capture.path);
    copyFileSync(capture.sourcePath, target);
    restrictMode(target, 0o600);
    assertAssetBytes(target, capture.sha256, id);
  }
  for (const asset of assets) {
    const relative = relativeAssets.find(
      (item) => item.sha256 === asset.sha256 && item.slot === asset.slot,
    );
    if (!relative) {
      continue;
    }
    const target = path.join(dir, relative.path);
    copyFileSync(asset.path, target);
    restrictMode(target, 0o600);
    assertAssetBytes(target, asset.sha256, id);
  }
  writePrivate(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writePrivate(path.join(dir, 'copy-sheet.md'), copySheet(manifest, input.reviewContact));
  writePrivate(path.join(dir, 'play-data-safety.csv'), manifest.privacy.playCsv);
  const contactFile = reviewContactFile(input.reviewContact, input.demoAccount);
  if (contactFile) {
    writePrivate(
      path.join(dir, 'review-contact.json'),
      `${JSON.stringify(contactFile, null, 2)}\n`,
    );
  }
  return { manifest, dir, findings };
}

function writePrivate(file: string, data: string): void {
  writeFileSync(file, data, { mode: 0o600 });
  restrictMode(file, 0o600);
}

function restrictMode(target: string, mode: number): void {
  try {
    chmodSync(target, mode);
  } catch {
    // Mode bits are best-effort outside POSIX.
  }
}

function applyMetadataOverrides(project: Project, drafts: MetadataDraft[]): MetadataDraft[] {
  const overrides = project.storeHints.metadataOverrides;
  if (!overrides) {
    return drafts;
  }
  const next = drafts.map((draft) => ({ ...draft, fields: { ...draft.fields } }));
  for (const [store, byLocale] of Object.entries(overrides)) {
    if (store !== 'apple' && store !== 'google') {
      continue;
    }
    for (const [locale, fields] of Object.entries(byLocale)) {
      let draft = next.find((item) => item.store === store && item.locale === locale);
      if (!draft) {
        draft = { store, locale, fields: {}, groundedIn: ['agentship.project.json'] };
        next.push(draft);
      }
      for (const [field, value] of Object.entries(fields)) {
        draft.fields = { ...draft.fields, [field]: value };
      }
    }
  }
  return next;
}

async function applyCustomAssets(
  input: SealInput,
): Promise<{ assets: Asset[]; findings: Finding[] }> {
  const assets = input.assets.map((asset) => ({ ...asset, captureIds: [...asset.captureIds] }));
  const findings: Finding[] = [];
  for (const custom of input.project.storeHints.customAssets ?? []) {
    const store: Store = custom.slot.startsWith('apple.') ? 'apple' : 'google';
    const reject = (message: string): void => {
      findings.push(
        finding({
          id: 'storeHints.customAsset.invalid',
          severity: 'blocker',
          store: 'project',
          stage: 'assets',
          message: `${custom.slot}/${custom.locale}: ${message}`,
          fix: 'Fix the customAssets entry in agentship.project.json, or remove it and render the slot instead.',
        }),
      );
    };
    if (!input.stores.includes(store)) {
      reject('the slot targets a store this packet does not ship.');
      continue;
    }
    if (!input.locales.includes(custom.locale)) {
      reject('the locale is not one of the packet locales.');
      continue;
    }
    const target = path.resolve(input.project.root, custom.path);
    if (!existsSync(target)) {
      reject(`the file ${target} does not exist.`);
      continue;
    }
    let meta: { width?: number; height?: number; format?: string; hasAlpha?: boolean };
    try {
      meta = await sharp(target).metadata();
    } catch {
      reject('the file is not a readable image.');
      continue;
    }
    const format = meta.format === 'png' ? 'png' : meta.format === 'jpeg' ? 'jpeg' : undefined;
    if (!format || !meta.width || !meta.height) {
      reject('the file must be a readable PNG or JPEG.');
      continue;
    }
    const record: Asset = {
      slot: custom.slot,
      locale: custom.locale,
      path: target,
      sha256: sha256(readFileSync(target)),
      width: meta.width,
      height: meta.height,
      format,
      hasAlpha: Boolean(meta.hasAlpha),
      captureIds: [],
    };
    const matches = assets.filter(
      (asset) => asset.slot === custom.slot && asset.locale === custom.locale,
    );
    if (matches.length === 0) {
      assets.push(record);
    } else {
      for (const asset of matches) {
        asset.path = record.path;
        asset.sha256 = record.sha256;
        asset.width = record.width;
        asset.height = record.height;
        asset.format = record.format;
        asset.hasAlpha = record.hasAlpha;
        asset.captureIds = [];
      }
    }
  }
  return { assets, findings };
}

function prepareCaptures(
  captures: Array<{ id: string; locale: string; sourcePath: string }>,
): Array<{ id: string; locale: string; path: string; sha256: string; sourcePath: string }> {
  const prepared = [];
  const seen = new Set<string>();
  for (const capture of captures) {
    if (seen.has(capture.id) || !existsSync(capture.sourcePath)) {
      continue;
    }
    seen.add(capture.id);
    const sha256Hex = sha256(readFileSync(capture.sourcePath));
    const ext =
      path
        .extname(capture.sourcePath)
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase() || 'img';
    const safe = capture.id.replace(/[^A-Za-z0-9_-]+/g, '').replace(/^-+|-+$/g, '') || 'capture';
    prepared.push({
      id: capture.id,
      locale: capture.locale,
      path: `captures/${safe}-${sha256Hex.slice(0, 8)}.${ext}`,
      sha256: sha256Hex,
      sourcePath: capture.sourcePath,
    });
  }
  return prepared;
}

function privacyBlock(
  input: SealInput,
  privacy: { appleSheet: Record<string, unknown>; playCsv: string },
): PacketManifest['privacy'] {
  const block: PacketManifest['privacy'] = {
    practices: input.practices ?? [],
    security: {
      ...(input.parent?.privacy.security ?? {}),
      ...(input.encryptionInTransit === undefined
        ? {}
        : { encryptionInTransit: input.encryptionInTransit }),
      ...(input.deletionMechanism === undefined
        ? {}
        : { deletionMechanism: input.deletionMechanism }),
    },
    appleSheet: privacy.appleSheet,
    playCsv: privacy.playCsv,
    confirmed: input.confirmPrivacy,
    filing: 'checklist',
  };
  const attestation = appleAttestation(input);
  if (attestation) {
    block.appleAttestation = attestation;
  }
  return block;
}

const ATTESTATION_STATEMENT =
  'attestation. The tool did not read the label back and did not write the label.';

function appleAttestation(
  input: SealInput,
): { entered: true; at: string; statement: string } | undefined {
  if (input.privacyAnswersEntered) {
    return { entered: true, at: new Date().toISOString(), statement: ATTESTATION_STATEMENT };
  }
  const parent = input.parent?.privacy.appleAttestation;
  if (parent?.entered === true && parent.at) {
    return { entered: true, at: parent.at, statement: parent.statement || ATTESTATION_STATEMENT };
  }
  return undefined;
}

function reviewContactFindings(stores: Store[], contact: ReviewContact | undefined): Finding[] {
  if (!stores.includes('apple')) {
    return [];
  }
  const missing = (['name', 'email', 'phone'] as const).filter(
    (field) => !contact?.[field]?.trim(),
  );
  if (missing.length === 0) {
    return [];
  }
  return [
    finding({
      id: 'metadata.required.missing',
      severity: 'blocker',
      store: 'apple',
      stage: 'metadata',
      field: 'reviewContact',
      message: `Apple review contact is missing ${missing.join(', ')}.`,
      fix: 'Pass review contact name, email, and phone to seal_packet. The demo password is not part of this contact.',
    }),
  ];
}

function packetReview(
  contact: ReviewContact | undefined,
  demoUsername: string | undefined,
): PacketReview | undefined {
  const username = demoUsername?.trim();
  if (!contact && !username) {
    return undefined;
  }
  return {
    name: contact?.name?.trim() ?? '',
    email: contact?.email?.trim() ?? '',
    phone: contact?.phone?.trim() ?? '',
    ...(contact?.notes?.trim() ? { notes: contact.notes.trim() } : {}),
    ...(username ? { demoUsername: username } : {}),
  };
}

function reviewContactFile(
  contact: ReviewContact | undefined,
  demoAccount: SealInput['demoAccount'],
): Record<string, string> | undefined {
  const username = demoAccount?.username?.trim();
  if (!contact && !username) {
    return undefined;
  }
  // The password is never written. Submit reads this file and must not be able to send it.
  const file: Record<string, string> = {
    name: contact?.name?.trim() ?? '',
    email: contact?.email?.trim() ?? '',
    phone: contact?.phone?.trim() ?? '',
  };
  if (contact?.notes?.trim()) {
    file.notes = contact.notes.trim();
  }
  if (username) {
    file.username = username;
    file.password = '[redacted]';
  }
  return file;
}

function nestMetadata(drafts: MetadataDraft[]): PacketManifest['metadata'] {
  const metadata: PacketManifest['metadata'] = {};
  for (const draft of drafts) {
    const byStore = metadata[draft.store] ?? {};
    metadata[draft.store] = byStore;
    byStore[draft.locale] = draft.fields;
  }
  return metadata;
}

function designHash(project: Project): string {
  const design = project.design;
  return sha256(
    canonicalize({
      color: design.color,
      family: design.font.family,
      files: design.font.files.map((file) => ({ weight: file.weight, sha256: file.sha256 })),
      bundledFallback: design.font.bundledFallback,
      substitution: design.font.substitution,
      spacing: design.spacing,
      radius: design.radius,
      logo: design.logo?.sha256,
      background: design.backgroundOverride?.sha256,
    }),
  );
}

function publicProject(project: Project): Record<string, unknown> {
  return {
    framework: project.framework,
    identity: project.identity,
    platforms: project.platforms,
    locales: project.locales,
    permissions: project.permissions.map((item) => ({
      platform: item.platform,
      key: item.key,
      reasonPresent: Boolean(item.reason?.trim()),
    })),
    storeHints: project.storeHints,
    sources: project.sources,
    design: {
      source: project.design.source,
      color: project.design.color,
      fontFamily: project.design.font.family,
      fontFiles: project.design.font.files.map((file) => ({
        weight: file.weight,
        sha256: file.sha256,
      })),
      bundledFallback: project.design.font.bundledFallback,
      ...(project.design.font.substitution
        ? { fontSubstitution: project.design.font.substitution }
        : {}),
      spacing: project.design.spacing,
      radius: project.design.radius,
      logoSha256: project.design.logo?.sha256,
      backgroundSha256: project.design.backgroundOverride?.sha256,
    },
  };
}

function copySheet(manifest: PacketManifest, reviewContact: SealInput['reviewContact']): string {
  const lines = [
    `# Submission packet ${manifest.id}`,
    '',
    `Stage: ${manifest.stage}`,
    `Submittable: ${manifest.submittable ? 'yes' : 'no'}`,
    `Snapshot: ${manifest.snapshotVersion}`,
    `Revision: ${manifest.revision}`,
    '',
  ];
  for (const store of manifest.stores) {
    const locales = manifest.metadata[store] ?? {};
    for (const [locale, fields] of Object.entries(locales)) {
      lines.push(`## ${store} (${locale})`, '');
      for (const [key, value] of Object.entries(fields)) {
        lines.push(`- ${key}: ${value}`);
      }
      lines.push('');
    }
  }
  if (reviewContact) {
    lines.push(
      '## Review contact',
      '',
      `- ${reviewContact.name} <${reviewContact.email}> ${reviewContact.phone}`,
      '',
    );
  }
  if (manifest.consoleChecklist.length > 0) {
    lines.push('## Console checklist', '');
    for (const item of manifest.consoleChecklist) {
      lines.push(`- ${item.id}: ${item.detail}`);
    }
    lines.push('');
  }
  if (manifest.privacy.appleAttestation?.entered) {
    lines.push(
      '## Apple privacy attestation',
      '',
      `The nutrition label is an attestation recorded at ${manifest.privacy.appleAttestation.at}. The tool did not read the label back and did not write the label.`,
      '',
    );
  }
  if (manifest.review?.demoUsername) {
    lines.push(
      '## Demo account',
      '',
      `- Username: ${manifest.review.demoUsername}`,
      '- Password: [redacted]. Paste it in App Store Connect. This tool does not send it.',
      '',
    );
  }
  lines.push('## Findings', '');
  if (manifest.preflight.length === 0) {
    lines.push('None.');
  } else {
    for (const item of manifest.preflight) {
      lines.push(`- [${item.severity}] ${item.id}: ${item.message}`);
    }
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function packageVersion(): string {
  return versionOfPackage(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'),
    'agentship-mcp',
  );
}

function rendererVersions(): PacketManifest['renderer'] {
  return {
    sharp: versionFromEntry('sharp'),
    satori: versionFromEntry('satori'),
    resvg: versionFromEntry('@resvg/resvg-js'),
  };
}

function versionFromEntry(name: string): string {
  let dir = path.dirname(require.resolve(name));
  for (let hop = 0; hop < 6; hop += 1) {
    const candidate = path.join(dir, 'package.json');
    if (existsSync(candidate)) {
      const version = versionOfPackage(candidate, name);
      if (version) {
        return version;
      }
    }
    dir = path.dirname(dir);
  }
  throw new Error(`Could not read the installed version of ${name}`);
}

function versionOfPackage(file: string, name: string): string {
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: string; version?: string };
  if (pkg.name !== name || !pkg.version) {
    return '';
  }
  return pkg.version;
}

export function readManifest(dir: string): PacketManifest {
  return JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as PacketManifest;
}
