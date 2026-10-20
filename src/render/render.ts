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
      const rendered = await renderFramed({
        tokens: input.project.design,
        capturePath: capture.path,
        headline: caption.headline,
        subhead: caption.subhead,
        width: slot.size[0],
        height: slot.size[1],
        feature: false,
        output: path.join(
          input.outputDir,
          `${slot.slot.replace('.', '-')}-${capture.locale}-${capture.id}.png`,
        ),
      });
      findings.push(...rendered.findings);
      assets.push({
        slot: slot.slot,
        locale: capture.locale,
        path: rendered.path,
        sha256: sha256(readFileSync(rendered.path)),
        width: rendered.width,
        height: rendered.height,
        format: 'png',
        hasAlpha: rendered.hasAlpha,
        captureIds: [capture.id],
        ...(capture.captionSharedFrom && capture.captionSharedFrom !== capture.locale
          ? { captionSharedFrom: capture.captionSharedFrom }
          : {}),
      });
    }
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
  if (input.stores.includes('google')) {
    const icon = await inspectPlayIcon(input.project, input.outputDir);
    if (icon.asset) {
      assets.push(icon.asset);
    }
    findings.push(...icon.findings);
  }
  return { assets, findings };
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
  const fontData = readFileSync(font.path);
  let captureNode: SatoriNode | undefined;
  if (input.capturePath) {
    const meta = await sharp(input.capturePath).metadata();
    const sourceWidth = meta.width ?? 1;
    const sourceHeight = meta.height ?? 1;
    const maxWidth = input.width - box.paddingX * 2;
    const maxHeight = Math.round((input.height - box.paddingY * 2) * 0.72);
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
        style: { width: fitted.width, height: fitted.height },
      },
    };
  }
  const tree = frameTree({
    tokens: input.tokens,
    headline: input.headline,
    subhead: input.subhead,
    captureNode,
    paddingX: box.paddingX,
    paddingY: box.paddingY,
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
  const flattened = await sharp(base)
    .composite([{ input: foreground, blend: 'over' }])
    .flatten({ background: input.tokens.color.background })
    .removeAlpha()
    .png()
    .toBuffer();
  writeFileSync(input.output, flattened);
  const meta = await sharp(flattened).metadata();
  return {
    path: input.output,
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    hasAlpha: Boolean(meta.hasAlpha),
    findings,
  };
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
    const logo = readFileSync(input.tokens.logo.path);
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
