import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Asset,
  blockers,
  type DataPractice,
  type Finding,
  hashManifest,
  type MetadataDraft,
  type PacketManifest,
  type Project,
  type Store,
  sha256,
} from '../domain.js';
import { packetDir } from '../home.js';
import { preflight } from '../preflight/run.js';
import { projectPrivacy } from '../privacy/project.js';
import { loadSnapshot } from '../snapshot.js';

const require = createRequire(import.meta.url);

export type SealInput = {
  project: Project;
  projectKey: string;
  stores: Store[];
  locales: string[];
  drafts: MetadataDraft[];
  assets: Asset[];
  confirmCopy: boolean;
  confirmPrivacy: boolean;
  requiresLogin: boolean;
  reviewContact?: { name: string; email: string; phone: string; notes?: string };
  demoAccount?: { username: string; password: string };
  acknowledgeWarningIds?: string[];
  parent?: PacketManifest;
  practices?: DataPractice[];
};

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
  const privacy = projectPrivacy({ practices: input.practices ?? [] });
  findings.push(...privacy.findings);
  const checked = await preflight({
    project: input.project,
    stores: input.stores,
    drafts: input.drafts,
    assets: input.assets,
    requiresLogin: input.requiresLogin,
    demoAccount: input.demoAccount,
    acknowledgedWarningIds: input.acknowledgeWarningIds,
  });
  findings.push(...checked.findings);
  const snapshot = loadSnapshot();
  const version = packageVersion();
  const renderer = rendererVersions();
  const metadata = nestMetadata(input.drafts);
  const relativeAssets = input.assets.map((asset) => ({
    ...asset,
    path: `assets/${asset.slot.replace('.', '-')}-${asset.locale}-${asset.sha256.slice(0, 8)}.png`,
  }));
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
    tokensHash: sha256(
      JSON.stringify(input.project.design.color) + input.project.design.font.family,
    ),
    metadata,
    assets: relativeAssets,
    privacy: {
      practices: input.practices ?? [],
      appleSheet: privacy.appleSheet,
      playCsv: privacy.playCsv,
      confirmed: input.confirmPrivacy,
      filing: 'checklist',
    },
    preflight: [],
    acknowledgedWarningIds: input.acknowledgeWarningIds ?? [],
    requiresLogin: input.requiresLogin,
    submittable: false,
    stage: 'draft',
  };
  const submittable = input.confirmCopy && input.confirmPrivacy && blockers(findings).length === 0;
  manifestWithoutHash.submittable = submittable;
  manifestWithoutHash.stage = submittable ? 'sealed' : 'draft';
  manifestWithoutHash.preflight = findings;
  const id = hashManifest(manifestWithoutHash);
  const createdAt = new Date().toISOString();
  const manifest: PacketManifest = { ...manifestWithoutHash, id, createdAt };
  const dir = packetDir(id);
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  for (const asset of input.assets) {
    const relative = relativeAssets.find(
      (item) => item.sha256 === asset.sha256 && item.slot === asset.slot,
    );
    if (!relative) {
      continue;
    }
    copyFileSync(asset.path, path.join(dir, relative.path));
  }
  writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(path.join(dir, 'copy-sheet.md'), copySheet(manifest, input.reviewContact));
  writeFileSync(path.join(dir, 'play-data-safety.csv'), manifest.privacy.playCsv);
  if (input.demoAccount) {
    writeFileSync(
      path.join(dir, 'review-contact.json'),
      `${JSON.stringify({ ...input.reviewContact, username: input.demoAccount.username, password: '[redacted]' }, null, 2)}\n`,
    );
  } else if (input.reviewContact) {
    writeFileSync(
      path.join(dir, 'review-contact.json'),
      `${JSON.stringify(input.reviewContact, null, 2)}\n`,
    );
  }
  return { manifest, dir, findings };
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
      bundledFallback: project.design.font.bundledFallback,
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
