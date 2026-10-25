import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import sharp from 'sharp';
import {
  type Asset,
  type AssetSlot,
  type DesignTokens,
  type Finding,
  finding,
  type Project,
  type Store,
  sha256,
} from '../domain.js';
import { policyHits } from '../metadata/limits.js';
import { loadSnapshot, pair } from '../snapshot.js';
import { containedSize, featureGraphicBox, screenshotBox } from './layout.js';

const MAX_CAPTURE_SCALE = 1.5;
const PNG_PALETTE_LIMIT = 256;

const fileBytes = new Map<string, Buffer>();

type SatoriNode = {
  type: string;
  props: Record<string, unknown>;
};

export type CaptureInput = {
  id: string;
  path: string;
  locale: string;
  captionSharedFrom?: string;
};
export type CaptionInput = { locale: string; captureId: string; headline: string; subhead: string };

export async function renderScreenshots(input: {
  project: Project;
  stores: Store[];
  captures: CaptureInput[];
  captions: CaptionInput[];
  outputDir: string;
}): Promise<{ assets: Asset[]; findings: Finding[] }> {
  const snapshot = loadSnapshot();
  const findings: Finding[] = [];
  const assets: Asset[] = [];
  mkdirSync(input.outputDir, { recursive: true });
  const iconPromise: Promise<{ asset?: Asset; findings: Finding[] }> = input.stores.includes(
    'google',
  )
    ? inspectPlayIcon(input.project, input.outputDir)
    : Promise.resolve({ findings: [] });
  const slots: Array<{ slot: AssetSlot; size: [number, number] }> = [];
  if (input.stores.includes('apple') && input.project.platforms.includes('ios')) {
    slots.push({
      slot: 'apple.iphone',
      size: pair(snapshot.implementation_choices.apple_iphone_screenshot_px, 'apple iphone'),
    });
    if (input.project.identity.ios?.supportsIpad === true) {
      slots.push({
        slot: 'apple.ipad',
        size: pair(snapshot.implementation_choices.apple_ipad_screenshot_px, 'apple ipad'),
      });
    }
  }
  if (input.stores.includes('google') && input.project.platforms.includes('android')) {
    slots.push({
      slot: 'play.phone',
      size: pair(snapshot.implementation_choices.play_phone_screenshot_px, 'play phone'),
    });
  }
  const pending: Array<Promise<{ asset: Asset; findings: Finding[] }>> = [];
  for (const capture of input.captures) {
    const captionLocale = capture.captionSharedFrom ?? capture.locale;
    const caption = input.captions.find(
      (item) => item.captureId === capture.id && item.locale === captionLocale,
    );
    if (!caption || (caption.locale !== capture.locale && !capture.captionSharedFrom)) {
      findings.push(
        finding({
          id: 'asset.capture.missing',
          severity: 'blocker',
          store: 'both',
          stage: 'assets',
          field: capture.id,
          message: `Capture ${capture.id} has no caption for ${capture.locale}. An ${captionLocale} caption is not reused unless captionSharedFrom is set.`,
          fix: 'Pass a headline and subhead for that locale, or set captionSharedFrom to confirm the share.',
        }),
      );
      continue;
    }
    findings.push(...captionPolicyFindings(caption.headline, caption.subhead));
    for (const slot of slots) {
      pending.push(
        renderSlot({
          project: input.project,
          capture,
          caption,
          slot: slot.slot,
          size: slot.size,
          outputDir: input.outputDir,
        }),
      );
    }
  }
  const [rendered, icon] = await Promise.all([Promise.all(pending), iconPromise]);
  for (const item of rendered) {
    findings.push(...item.findings);
    assets.push(item.asset);
  }
  if (input.stores.includes('google') && input.project.platforms.includes('android')) {
    const target = snapshot.implementation_choices.play_phone_screenshot_count_target;
    const phones = assets.filter((asset) => asset.slot === 'play.phone').length;
    if (phones < target) {
      findings.push(
        finding({
          id: 'asset.play_phone.below_target',
          severity: 'warning',
          store: 'google',
          stage: 'assets',
          message: `Play phone screenshots are ${phones}. The snapshot target is ${target}. Publish still allows fewer when the minimum count is met.`,
          fix: 'Add captures until the Play phone set reaches the snapshot target.',
        }),
      );
    }
  }
  if (icon.asset) {
    assets.push(icon.asset);
  }
  findings.push(...icon.findings);
  return { assets, findings };
}

async function renderSlot(input: {
  project: Project;
  capture: CaptureInput;
  caption: CaptionInput;
  slot: AssetSlot;
  size: [number, number];
  outputDir: string;
}): Promise<{ asset: Asset; findings: Finding[] }> {
  const rendered = await renderFramed({
    tokens: input.project.design,
    capturePath: input.capture.path,
    headline: input.caption.headline,
    subhead: input.caption.subhead,
    width: input.size[0],
    height: input.size[1],
    feature: false,
    output: path.join(
      input.outputDir,
      `${input.slot.replace('.', '-')}-${input.capture.locale}-${input.capture.id}.png`,
    ),
  });
  return {
    findings: rendered.findings,
    asset: {
      slot: input.slot,
      locale: input.capture.locale,
      path: rendered.path,
      sha256: sha256(readFileSync(rendered.path)),
      width: rendered.width,
      height: rendered.height,
      format: 'png',
      hasAlpha: rendered.hasAlpha,
      captureIds: [input.capture.id],
      ...(input.capture.captionSharedFrom &&
      input.capture.captionSharedFrom !== input.capture.locale
        ? { captionSharedFrom: input.capture.captionSharedFrom }
        : {}),
    },
  };
}

export async function renderFeatureGraphic(input: {
  project: Project;
  locale: string;
  headline: string;
  subhead?: string;
  outputDir: string;
}): Promise<{ asset?: Asset; findings: Finding[] }> {
  const snapshot = loadSnapshot();
  const [width, height] = pair(snapshot.google_play.feature_graphic.px, 'feature graphic');
  mkdirSync(input.outputDir, { recursive: true });
  const output = path.join(input.outputDir, `play-feature-${input.locale}.png`);
  const findings = captionPolicyFindings(input.headline, input.subhead ?? '');
  const rendered = await renderFramed({
    tokens: input.project.design,
    headline: input.headline,
    subhead: input.subhead ?? '',
    width,
    height,
    feature: true,
    output,
  });
  const asset: Asset = {
    slot: 'play.feature_graphic',
    locale: input.locale,
    path: rendered.path,
    sha256: sha256(readFileSync(rendered.path)),
    width: rendered.width,
    height: rendered.height,
    format: 'png',
    hasAlpha: rendered.hasAlpha,
    captureIds: [],
  };
  return { asset, findings: [...findings, ...rendered.findings] };
}

async function renderFramed(input: {
  tokens: DesignTokens;
  capturePath?: string;
  headline: string;
  subhead: string;
  width: number;
  height: number;
  feature: boolean;
  output: string;
}): Promise<{
  path: string;
  width: number;
  height: number;
  hasAlpha: boolean;
  findings: Finding[];
}> {
  const findings: Finding[] = [];
  const box = input.feature
    ? featureGraphicBox(input.width, input.height)
    : screenshotBox(input.width, input.height);
  const font = input.tokens.font.files[0];
  if (!font) {
    throw new Error('Design tokens have no font file');
  }
  const fontData = cachedFile(font.path);
  let captureNode: SatoriNode | undefined;
  if (input.capturePath) {
    const meta = await sharp(input.capturePath).metadata();
    const sourceWidth = meta.width ?? 1;
    const sourceHeight = meta.height ?? 1;
    const maxWidth = input.width - box.paddingX * 2;
    const maxHeight = Math.round((input.height - box.paddingY * 2) * (input.feature ? 0.72 : 0.62));
    const fitted = containedSize(sourceWidth, sourceHeight, maxWidth, maxHeight, MAX_CAPTURE_SCALE);
    if (fitted.capped) {
      findings.push(
        finding({
          id: 'asset.capture.upscale',
          severity: 'warning',
          store: 'project',
          stage: 'assets',
          message: `Capture would need more than ${MAX_CAPTURE_SCALE}× scaling. It was capped and letterboxed.`,
          fix: 'Provide a capture closer to the store pixel size.',
        }),
      );
    }
    const png = await sharp(input.capturePath)
      .resize(fitted.width, fitted.height, { fit: 'fill' })
      .png()
      .toBuffer();
    captureNode = {
      type: 'img',
      props: {
        src: `data:image/png;base64,${png.toString('base64')}`,
        width: fitted.width,
        height: fitted.height,
        style: {
          width: fitted.width,
          height: fitted.height,
          ...(input.feature
            ? {}
            : {
                borderRadius: Math.round(input.width * 0.045),
                boxShadow: '0 30px 80px rgba(0, 0, 0, 0.22)',
              }),
        },
      },
    };
  }
  const tree = input.feature
    ? frameTree({
        tokens: input.tokens,
        headline: input.headline,
        subhead: input.subhead,
        captureNode,
        paddingX: box.paddingX,
        paddingY: box.paddingY,
      })
    : heroTree({
        tokens: input.tokens,
        headline: input.headline,
        subhead: input.subhead,
        captureNode,
        width: input.width,
        height: input.height,
      });
  const svg = await satori(tree, {
    width: input.width,
    height: input.height,
    fonts: [
      {
        name: input.tokens.font.family,
        data: fontData,
        weight: 400,
        style: 'normal',
      },
    ],
  });
  const raster = new Resvg(svg, {
    fitTo: { mode: 'width', value: input.width },
    background: 'rgba(0, 0, 0, 0)',
  }).render();
  const foreground = await sharp(raster.asPng())
    .resize(input.width, input.height, { fit: 'fill' })
    .png()
    .toBuffer();
  const base = await backgroundLayer(input.tokens, input.width, input.height);
  const { data, info } = await sharp(base)
    .composite([{ input: foreground, blend: 'over' }])
    .flatten({ background: input.tokens.color.background })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = asChannels(info.channels);
  const encoded = await encodeScreenshotPng(data, {
    width: info.width,
    height: info.height,
    channels,
  });
  writeFileSync(input.output, encoded);
  return {
    path: input.output,
    width: info.width,
    height: info.height,
    hasAlpha: channels === 4,
    findings,
  };
}

function cachedFile(file: string): Buffer {
  const hit = fileBytes.get(file);
  if (hit) {
    return hit;
  }
  const bytes = readFileSync(file);
  fileBytes.set(file, bytes);
  return bytes;
}

function asChannels(channels: number): 1 | 2 | 3 | 4 {
  switch (channels) {
    case 1:
    case 2:
    case 3:
    case 4:
      return channels;
    default:
      throw new Error(`Unexpected image channels ${channels}`);
  }
}

async function encodeScreenshotPng(
  raw: Buffer,
  info: { width: number; height: number; channels: 1 | 2 | 3 | 4 },
): Promise<Buffer> {
  const source = () => sharp(raw, { raw: info });
  const compressed = () => source().png({ compressionLevel: 9, palette: false }).toBuffer();
  if (!fitsPngPalette(raw, info.channels)) {
    return compressed();
  }
  const paletted = await source()
    .png({
      palette: true,
      quality: 100,
      dither: 0,
      compressionLevel: 9,
      colours: PNG_PALETTE_LIMIT,
    })
    .toBuffer();
  const decoded = await sharp(paletted).raw().toBuffer();
  if (decoded.length === raw.length && decoded.equals(raw)) {
    return paletted;
  }
  return compressed();
}

function fitsPngPalette(raw: Buffer, channels: number): boolean {
  if (channels !== 3 && channels !== 4) {
    return false;
  }
  const seen = new Set<number>();
  for (let index = 0; index < raw.length; index += channels) {
    const key = ((raw[index] ?? 0) << 16) | ((raw[index + 1] ?? 0) << 8) | (raw[index + 2] ?? 0);
    if (channels === 4) {
      seen.add((key << 8) | (raw[index + 3] ?? 0));
    } else {
      seen.add(key);
    }
    if (seen.size > PNG_PALETTE_LIMIT) {
      return false;
    }
  }
  return true;
}

function frameTree(input: {
  tokens: DesignTokens;
  headline: string;
  subhead: string;
  captureNode?: SatoriNode;
  paddingX: number;
  paddingY: number;
}): SatoriNode {
  const children: SatoriNode[] = [
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: input.tokens.spacing,
        },
        children: [
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                fontSize: 64,
                color: input.tokens.color.text,
                fontFamily: input.tokens.font.family,
              },
              children: input.headline,
            },
          },
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                fontSize: 32,
                color: input.tokens.color.secondary,
                fontFamily: input.tokens.font.family,
              },
              children: input.subhead,
            },
          },
        ],
      },
    },
  ];
  if (input.captureNode) {
    children.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexGrow: 1,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: input.tokens.spacing * 2,
        },
        children: input.captureNode,
      },
    });
  }
  if (input.tokens.logo) {
    const logo = cachedFile(input.tokens.logo.path);
    children.push({
      type: 'img',
      props: {
        src: dataUri(logo),
        width: 72,
        height: 72,
        style: { width: 72, height: 72, marginTop: input.tokens.spacing },
      },
    });
  }
  return {
    type: 'div',
    props: {
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'transparent',
        paddingTop: input.paddingY,
        paddingBottom: input.paddingY,
        paddingLeft: input.paddingX,
        paddingRight: input.paddingX,
      },
      children,
    },
  };
}

function wrapText(value: string, maxChars: number, maxLines = 4): string[] {
  const words = value.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current.length > 0) {
        lines.push(current);
      }
      current = word;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function heroTree(input: {
  tokens: DesignTokens;
  headline: string;
  subhead: string;
  captureNode?: SatoriNode;
  width: number;
  height: number;
}): SatoriNode {
  const paddingX = Math.round(input.width * 0.075);
  const paddingY = Math.round(input.height * 0.045);
  const headlineSize = Math.max(24, Math.round(input.width * 0.066));
  const subheadSize = Math.max(16, Math.round(input.width * 0.032));
  const gap = Math.round(input.height * 0.018);
  const lineWidth = input.width - paddingX * 2;
  const headlineChars = Math.max(8, Math.floor(lineWidth / (headlineSize * 0.52)));
  const subheadChars = Math.max(8, Math.floor(lineWidth / (subheadSize * 0.5)));
  const headlineLines = wrapText(input.headline, headlineChars, 3);
  const subheadLines = wrapText(input.subhead, subheadChars, 3);
  const text: SatoriNode[] = [
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          width: '100%',
          flexDirection: 'column',
          fontSize: headlineSize,
          lineHeight: 1.08,
          letterSpacing: -0.5,
          color: input.tokens.color.text,
          fontFamily: input.tokens.font.family,
        },
        children: headlineLines.map((line) => ({
          type: 'div',
          props: { style: { display: 'flex' }, children: line },
        })),
      },
    },
  ];
  if (input.subhead) {
    text.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          width: '100%',
          flexDirection: 'column',
          fontSize: subheadSize,
          lineHeight: 1.3,
          color: input.tokens.color.secondary,
          fontFamily: input.tokens.font.family,
        },
        children: subheadLines.map((line) => ({
          type: 'div',
          props: { style: { display: 'flex' }, children: line },
        })),
      },
    });
  }
  const children: SatoriNode[] = [
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          position: 'absolute',
          top: -Math.round(input.width * 0.16),
          right: -Math.round(input.width * 0.12),
          width: Math.round(input.width * 0.55),
          height: Math.round(input.width * 0.55),
          borderRadius: '50%',
          backgroundColor: input.tokens.color.accent,
          opacity: 0.12,
        },
        children: [],
      },
    },
    {
      type: 'div',
      props: { style: { display: 'flex', flexDirection: 'column', gap }, children: text },
    },
  ];
  if (input.captureNode) {
    children.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexGrow: 1,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Math.round(gap * 1.5),
        },
        children: [input.captureNode],
      },
    });
  }
  if (input.tokens.logo) {
    children.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: Math.round(input.height * 0.02),
        },
        children: [
          {
            type: 'img',
            props: {
              src: dataUri(cachedFile(input.tokens.logo.path)),
              width: 72,
              height: 72,
              style: { width: 72, height: 72, borderRadius: 16 },
            },
          },
        ],
      },
    });
  }
  return {
    type: 'div',
    props: {
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        position: 'relative',
        flexDirection: 'column',
        overflow: 'hidden',
        backgroundImage: `linear-gradient(180deg, ${input.tokens.color.surface} 0%, ${input.tokens.color.background} 100%)`,
        paddingTop: paddingY,
        paddingBottom: paddingY,
        paddingLeft: paddingX,
        paddingRight: paddingX,
      },
      children,
    },
  };
}

function captionPolicyFindings(headline: string, subhead: string): Finding[] {
  const findings: Finding[] = [];
  const fields = [
    ['headline', headline],
    ['subhead', subhead],
  ] as const;
  for (const [field, value] of fields) {
    const hit = policyHits(value);
    if (!hit) {
      continue;
    }
    findings.push(
      finding({
        id: 'metadata.policy_wording',
        severity: 'warning',
        store: 'both',
        stage: 'assets',
        field,
        message: `Screenshot caption ${field} contains the ranking or price claim "${hit}".`,
        fix: 'Remove the claim. Captions and feature-graphic headlines use the metadata denylist.',
      }),
    );
  }
  return findings;
}

async function backgroundLayer(
  tokens: DesignTokens,
  width: number,
  height: number,
): Promise<Buffer> {
  if (tokens.backgroundOverride) {
    return sharp(tokens.backgroundOverride.path)
      .resize(width, height, { fit: 'cover', position: 'centre' })
      .flatten({ background: tokens.color.background })
      .removeAlpha()
      .png()
      .toBuffer();
  }
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: tokens.color.background,
    },
  })
    .png()
    .toBuffer();
}

function dataUri(bytes: Buffer): string {
  return `data:${sniffImageMime(bytes)};base64,${bytes.toString('base64')}`;
}

function sniffImageMime(bytes: Buffer): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return 'image/png';
}

async function inspectPlayIcon(
  project: Project,
  outputDir: string,
): Promise<{ asset?: Asset; findings: Finding[] }> {
  const snapshot = loadSnapshot();
  const [width, height] = pair(snapshot.google_play.icon.px, 'play icon');
  const source = project.storeHints.playIcon
    ? path.resolve(project.root, project.storeHints.playIcon)
    : undefined;
  if (!source) {
    return { findings: [] };
  }
  const meta = await sharp(source).metadata();
  const destination = path.join(outputDir, 'play-icon.png');
  writeFileSync(destination, readFileSync(source));
  const asset: Asset = {
    slot: 'play.icon',
    locale: project.locales[0] ?? 'en-US',
    path: destination,
    sha256: sha256(readFileSync(destination)),
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    format: 'png',
    hasAlpha: Boolean(meta.hasAlpha),
    captureIds: [],
  };
  const findings: Finding[] = [];
  if (asset.width !== width || asset.height !== height || !asset.hasAlpha) {
    findings.push(
      finding({
        id: 'asset.play_icon',
        severity: 'blocker',
        store: 'google',
        stage: 'assets',
        message: `Play icon is ${asset.width}×${asset.height}, alpha=${asset.hasAlpha}. Required ${width}×${height} with alpha.`,
        fix: 'Replace playIcon with a 512×512 32-bit PNG.',
      }),
    );
  }
  return { asset, findings };
}
