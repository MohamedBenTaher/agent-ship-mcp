import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  type Asset,
  type AssetSlot,
  assertNever,
  INTERNAL_STATUSES,
  type InternalStatus,
  type PacketCapture,
  type PacketManifest,
  type Store,
} from '../domain.js';
import { policyHits } from '../metadata/limits.js';
import { launchKitAllowed } from '../monitor/machine.js';
import { assertAssetBytes } from '../packet/integrity.js';
import { containedSize } from '../render/layout.js';

export const LAUNCH_KIT_NOT_APPROVED = 'launch_kit.not_approved';

const GIF_BYTE_LIMIT = 15 * 1024 * 1024;
const GIF_MAX_LONG_SIDE = 1200;
const FRAME_DELAY_MS = 1000;
const GIF_PASSES = [
  { longSide: GIF_MAX_LONG_SIDE, colours: 256, dither: 0, effort: 1 },
  { longSide: 960, colours: 128, dither: 0.5, effort: 4 },
  { longSide: 720, colours: 64, dither: 0.5, effort: 4 },
  { longSide: 480, colours: 32, dither: 0, effort: 1 },
] as const;

export class LaunchKitRefusal extends Error {
  readonly code = LAUNCH_KIT_NOT_APPROVED;

  constructor(packetId: string, stage: string) {
    super(
      [
        `${LAUNCH_KIT_NOT_APPROVED}: packet ${packetId} is ${stage}.`,
        'Launch Kit exports only when every targeted store is approved or released, and wrote nothing.',
      ].join(' '),
    );
    this.name = 'LaunchKitRefusal';
  }
}

export type LaunchKitFile = {
  path: string;
  role: 'status' | 'post' | 'before-after' | 'preview' | 'manifest';
};

export type LaunchKitManifest = {
  packetId: string;
  appName: string;
  version: string;
  stores: Store[];
  stage: 'sealed';
  stateLabel: string;
  statuses: Array<{ store: string; internal: string; raw: string }>;
  createdAt: string;
  exportedAt: string;
  files: LaunchKitFile[];
  omitted: Array<{ path: string; reason: string }>;
};

export type LaunchKitResult = {
  dir: string;
  files: string[];
  manifest: LaunchKitManifest;
};

type Preview =
  | { kind: 'omitted'; reason: string }
  | { kind: 'gif'; bytes: Buffer; width: number; height: number; frames: number };

export async function writeLaunchKit(input: {
  manifest: PacketManifest;
  status: Array<{ store: string; internal: string; raw: string; source?: string }>;
  packetDirectory: string;
}): Promise<LaunchKitResult> {
  if (input.manifest.stage !== 'sealed') {
    throw new LaunchKitRefusal(input.manifest.id, input.manifest.stage);
  }
  const identity = readIdentity(input.manifest.project);
  const picks = input.manifest.creativePicks;
  const kitAssets = picks
    ? input.manifest.assets.filter(
        (asset) => !asset.variant || picks[`${asset.slot}:${asset.locale}`] === asset.variant,
      )
    : input.manifest.assets;
  const copied = planCopies(kitAssets, input.manifest.captures ?? []);
  const sources = copied.map((item) => ({
    ...item,
    source: resolveInside(input.packetDirectory, item.packetPath),
  }));
  for (const item of sources) {
    const expected =
      item.kind === 'render'
        ? item.asset.sha256
        : input.manifest.captures?.find((capture) => capture.path === item.packetPath)?.sha256;
    if (!expected) {
      throw new Error(
        `Packet ${input.manifest.id} has no recorded hash for ${item.packetPath}. Launch Kit wrote nothing.`,
      );
    }
    assertAssetBytes(item.source, expected, input.manifest.id);
  }
  const screenshots = sources.filter(
    (item) => item.kind === 'render' && isScreenshot(item.asset.slot),
  );
  const preview = await previewGif(
    screenshots.map((item) => item.source),
    identity.background,
  );
  const exportedAt = new Date().toISOString();
  const stateLabel = describeState(input.status);
  const omitted =
    preview.kind === 'omitted' ? [{ path: 'preview.gif', reason: preview.reason }] : [];
  const files: LaunchKitFile[] = [
    { path: 'status.md', role: 'status' },
    { path: 'post.md', role: 'post' },
    ...copied.map((item) => ({ path: item.file, role: 'before-after' as const })),
  ];
  if (preview.kind === 'gif') {
    files.push({ path: 'preview.gif', role: 'preview' });
  }
  files.push({ path: 'manifest.json', role: 'manifest' });
  const kit: LaunchKitManifest = {
    packetId: input.manifest.id,
    appName: identity.name,
    version: identity.version,
    stores: input.manifest.stores,
    stage: 'sealed',
    stateLabel,
    statuses: input.status,
    createdAt: input.manifest.createdAt,
    exportedAt,
    files,
    omitted,
  };
  const statusText = statusMarkdown({
    manifest: input.manifest,
    identity,
    stateLabel,
    statuses: input.status,
    exportedAt,
    copies: copied,
    preview,
  });
  const postText = postMarkdown({
    name: identity.name,
    version: identity.version,
    label: stateLabel,
    blurb: listingBlurb(input.manifest),
    stores: input.manifest.stores,
  });
  const dir = path.join(input.packetDirectory, 'launch-kit');
  const beforeDir = path.join(dir, 'before-after');
  try {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(beforeDir, { recursive: true });
    for (const item of sources) {
      copyFileSync(item.source, path.join(dir, item.file));
    }
    if (preview.kind === 'gif') {
      writeFileSync(path.join(dir, 'preview.gif'), preview.bytes);
    }
    writeFileSync(path.join(dir, 'post.md'), postText);
    writeFileSync(path.join(dir, 'status.md'), statusText);
    writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(kit, null, 2)}\n`);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return {
    dir,
    files: kit.files.map((file) => path.join(dir, file.path)),
    manifest: kit,
  };
}

function planCopies(
  assets: Asset[],
  captures: PacketCapture[],
): Array<{ asset: Asset; file: string; packetPath: string; kind: 'source' | 'render' }> {
  const planned = [];
  for (const [index, asset] of assets.entries()) {
    const ordinal = String(index + 1).padStart(2, '0');
    const captureId = asset.captureIds[0];
    const capture = captureId ? captures.find((item) => item.id === captureId) : undefined;
    const stem = `${ordinal}-${safeSegment(asset.slot)}-${safeSegment(asset.locale)}`;
    if (capture) {
      const ext =
        path
          .extname(capture.path)
          .replace(/[^a-z0-9]/gi, '')
          .toLowerCase() || 'img';
      planned.push({
        asset,
        kind: 'source' as const,
        packetPath: capture.path,
        file: path.join('before-after', `${stem}-${safeSegment(capture.id)}-source.${ext}`),
      });
    }
    const captureLabel = captureId ? `-${safeSegment(captureId)}` : '';
    planned.push({
      asset,
      kind: 'render' as const,
      packetPath: asset.path,
      file: path.join('before-after', `${stem}${captureLabel}.${extension(asset.format)}`),
    });
  }
  return planned;
}

function isScreenshot(slot: AssetSlot): boolean {
  switch (slot) {
    case 'apple.iphone':
    case 'apple.ipad':
    case 'play.phone':
    case 'play.tablet7':
    case 'play.tablet10':
      return true;
    case 'apple.icon':
    case 'apple.product_page_header':
    case 'apple.search_results':
    case 'play.feature_graphic':
    case 'play.icon':
      return false;
    default:
      return assertNever(slot, 'isScreenshot');
  }
}

function extension(format: Asset['format']): string {
  switch (format) {
    case 'png':
      return 'png';
    case 'jpeg':
      return 'jpg';
    default:
      return assertNever(format, 'extension');
  }
}

export async function previewGif(
  frames: string[],
  background: { r: number; g: number; b: number },
): Promise<Preview> {
  if (frames.length < 2) {
    return {
      kind: 'omitted',
      reason: 'Fewer than two screenshot frames are on the packet.',
    };
  }
  let lastBytes = 0;
  for (const pass of GIF_PASSES) {
    const built = await encodeGif(
      frames,
      background,
      pass.longSide,
      pass.colours,
      pass.dither,
      pass.effort,
    );
    lastBytes = built.bytes.length;
    if (built.bytes.length <= GIF_BYTE_LIMIT) {
      return {
        kind: 'gif',
        bytes: built.bytes,
        width: built.width,
        height: built.height,
        frames: frames.length,
      };
    }
  }
  throw new Error(
    `preview.gif is ${lastBytes} bytes, above the 15 MB cap, after shrinking the frames. Launch Kit wrote nothing.`,
  );
}

async function encodeGif(
  frames: string[],
  background: { r: number; g: number; b: number },
  longSide: number,
  colours: number,
  dither: number,
  effort: number,
): Promise<{ bytes: Buffer; width: number; height: number }> {
  const fitted = await Promise.all(
    frames.map(async (frame) => {
      const meta = await sharp(frame).metadata();
      const size = containedSize(meta.width ?? 1, meta.height ?? 1, longSide, longSide, 1);
      return { frame, width: size.width, height: size.height };
    }),
  );
  const width = Math.max(...fitted.map((item) => item.width));
  const height = Math.max(...fitted.map((item) => item.height));
  const pages = await Promise.all(
    fitted.map(async (item) => {
      const resized = await sharp(item.frame)
        .resize(item.width, item.height, { fit: 'fill' })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return sharp({
        create: { width, height, channels: 3, background },
      })
        .composite([
          {
            input: resized.data,
            raw: {
              width: resized.info.width,
              height: resized.info.height,
              channels: resized.info.channels,
            },
            left: Math.floor((width - item.width) / 2),
            top: Math.floor((height - item.height) / 2),
          },
        ])
        .png({ compressionLevel: 1, palette: false })
        .toBuffer();
    }),
  );
  const bytes = await sharp(pages, { join: { animated: true } })
    .gif({
      delay: pages.map(() => FRAME_DELAY_MS),
      loop: 0,
      effort,
      colours,
      dither,
      keepDuplicateFrames: true,
    })
    .toBuffer();
  return { bytes, width, height };
}

function statusMarkdown(input: {
  manifest: PacketManifest;
  identity: Identity;
  stateLabel: string;
  statuses: Array<{ store: string; internal: string; raw: string }>;
  exportedAt: string;
  copies: Array<{ asset: Asset; file: string; kind: 'source' | 'render' }>;
  preview: Preview;
}): string {
  const lines = [
    `# ${input.identity.name}`,
    '',
    `- App: ${input.identity.name}`,
    `- Version: ${input.identity.version}`,
  ];
  if (input.identity.build) {
    lines.push(`- Build: ${input.identity.build}`);
  }
  lines.push(
    `- Stores: ${input.manifest.stores.join(', ')}`,
    `- Packet: ${input.manifest.id}`,
    `- State: ${input.stateLabel}`,
    `- Created: ${input.manifest.createdAt}`,
    `- Exported: ${input.exportedAt}`,
    '',
  );
  if (input.statuses.length > 0) {
    lines.push('## Recorded status', '');
    for (const status of input.statuses) {
      lines.push(`- ${status.store}: ${status.internal} (raw ${status.raw})`);
    }
    lines.push('');
  }
  lines.push(...listingSection(input.manifest));
  lines.push(
    '## Before and after',
    '',
    'Source captures sit beside the rendered store images, in packet order. A slot with no capture id has only the render.',
    '',
  );
  if (input.copies.length === 0) {
    lines.push('No rendered assets were on the packet.', '');
  } else {
    input.copies.forEach((item, index) => {
      const role = item.kind === 'source' ? 'source capture' : 'rendered';
      lines.push(
        `${index + 1}. \`${item.file}\` — ${role}, ${item.asset.slot}, ${item.asset.locale}`,
      );
    });
    lines.push('');
  }
  lines.push('## Preview', '');
  if (input.preview.kind === 'omitted') {
    lines.push('preview.gif was omitted because the packet has fewer than two screenshot frames.');
  } else {
    lines.push(
      `preview.gif is a slideshow of ${input.preview.frames} screenshot frames in packet order, ${input.preview.width}×${input.preview.height}, each frame held for 1 second. It is not a recording of the app.`,
    );
  }
  lines.push(
    '',
    'The preview GIF is kept under 15 MB, and the long side is at most 1200 px. That size cap is a practical choice for sharing, not a store rule.',
    '',
    '## Checklist',
    '',
    '- The listing fields above are the sealed packet copy.',
    '- The images in before-after/ place each stored source capture beside its rendered store image, in packet order.',
    '- post.md is a draft for X. This tool did not post it.',
    '- This export did not contact a store and did not change the packet status.',
    '',
  );
  return `${lines.join('\n')}\n`;
}

function listingSection(manifest: PacketManifest): string[] {
  const lines = ['## Listing', ''];
  for (const store of manifest.stores) {
    const locales = manifest.metadata[store] ?? {};
    const names = Object.keys(locales);
    if (names.length === 0) {
      lines.push(`### ${store}`, '', 'No listing fields were sealed.', '');
      continue;
    }
    for (const locale of names) {
      lines.push(`### ${store} (${locale})`, '');
      const fields = locales[locale] ?? {};
      const entries = Object.entries(fields).filter(([, value]) => value.trim() !== '');
      if (entries.length === 0) {
        lines.push('No listing fields were sealed.', '');
        continue;
      }
      for (const [key, value] of entries) {
        lines.push(`- ${key}: ${value.replace(/\s+/g, ' ').trim()}`);
      }
      lines.push('');
    }
  }
  return lines;
}

function postMarkdown(input: {
  name: string;
  version: string;
  label: string;
  blurb: string;
  stores: Store[];
}): string {
  const title = [input.name, input.version].filter((part) => part.length > 0).join(' ');
  const lead = scrubRanking(postLead(title, input.label));
  const blurb = scrubRanking(input.blurb);
  const lines = [];
  if (lead) {
    lines.push(lead, '');
  }
  if (blurb) {
    lines.push(blurb, '');
  }
  if (input.stores.length > 0) {
    lines.push(`Prepared for ${storeList(input.stores)}.`, '');
  }
  lines.push('This draft is for X. It was not posted.', '');
  return `${lines.join('\n')}\n`;
}

function scrubRanking(text: string): string {
  const kept = text
    .split('\n')
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !policyHits(part));
  return kept.join(' ');
}

function postLead(title: string, label: string): string {
  if (label.startsWith('Released')) {
    return `${title} is released.`;
  }
  if (label.startsWith('Approved, not released')) {
    return `${title} is approved and not released.`;
  }
  return title;
}

function listingBlurb(manifest: PacketManifest): string {
  for (const store of manifest.stores) {
    const locales = manifest.metadata[store] ?? {};
    for (const fields of Object.values(locales)) {
      const text =
        fields.description ||
        fields.fullDescription ||
        fields.subtitle ||
        fields.shortDescription ||
        '';
      const sentence = firstSentence(text);
      if (sentence) {
        return sentence;
      }
    }
  }
  return '';
}

function firstSentence(source: string): string {
  const sentence = source.split(/(?<=\.)\s/)[0] ?? source;
  return sentence.replace(/\s+/g, ' ').trim();
}

function storeList(stores: Store[]): string {
  const names = stores.map((store) => storeName(store));
  if (names.length === 1) {
    return names[0] ?? '';
  }
  const tail = names[names.length - 1] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${tail}`;
}

function storeName(store: Store): string {
  switch (store) {
    case 'apple':
      return 'the App Store';
    case 'google':
      return 'Google Play';
    default:
      return assertNever(store, 'storeName');
  }
}

function describeState(statuses: Array<{ store: string; internal: string }>): string {
  if (statuses.length === 0) {
    return 'Sealed. No store approval is recorded.';
  }
  const internals: InternalStatus[] = [];
  for (const status of statuses) {
    if (!isInternalStatus(status.internal)) {
      return `Sealed. No store approval is recorded (${statusDetail(statuses)}).`;
    }
    internals.push(status.internal);
  }
  if (internals.every((status) => status === 'released')) {
    return 'Released.';
  }
  if (internals.every((status) => status === 'approved')) {
    return 'Approved, not released.';
  }
  if (internals.every((status) => launchKitAllowed(status))) {
    return 'Approved, not released on every store.';
  }
  if (internals.some((status) => launchKitAllowed(status))) {
    return `Recorded status is mixed (${statusDetail(statuses)}).`;
  }
  return `Sealed. No store approval is recorded (${statusDetail(statuses)}).`;
}

function statusDetail(
  statuses: Array<{ store: string; internal: string; source?: string }>,
): string {
  return statuses
    .map((item) => `${item.store}=${item.internal}${item.source ? ` (${item.source})` : ''}`)
    .join(', ');
}

function isInternalStatus(value: string): value is InternalStatus {
  for (const status of INTERNAL_STATUSES) {
    if (status === value) {
      return true;
    }
  }
  return false;
}

type Identity = {
  name: string;
  version: string;
  build: string;
  background: { r: number; g: number; b: number };
};

function readIdentity(project: Record<string, unknown>): Identity {
  const identity = record(project.identity);
  const design = record(project.design);
  const color = record(design?.color);
  return {
    name: text(identity?.displayName) || 'App',
    version: text(identity?.version),
    build: text(identity?.buildNumber),
    background: parseHex(text(color?.background)),
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) {
    return { r: 255, g: 255, b: 255 };
  }
  const value = Number.parseInt(match[1], 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function resolveInside(root: string, relative: string): string {
  if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) {
    throw new Error(`Packet asset path is not inside the packet: ${relative}`);
  }
  const source = path.resolve(root, relative);
  const base = path.resolve(root);
  if (source !== base && !source.startsWith(`${base}${path.sep}`)) {
    throw new Error(`Packet asset path is not inside the packet: ${relative}`);
  }
  return source;
}

function safeSegment(value: string): string {
  const cleaned = value
    .replaceAll('.', '-')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'asset';
}
