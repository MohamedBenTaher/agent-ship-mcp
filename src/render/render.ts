import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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
import { assetPolicyHits } from '../metadata/limits.js';
import { loadSnapshot, pair } from '../snapshot.js';
import { appCategory, categoryStyle } from './category.js';
import { creativeTree } from './creative.js';
import { renderHtmlFramed } from './html-shots.js';
import { containedSize, featureGraphicBox } from './layout.js';
import {
  contrast,
  deviceRect,
  readableOn,
  type SatoriNode,
  sceneFor,
  storyGeometry,
  storyTree,
  stripEmphasis,
} from './story.js';
import { renderTakumi } from './takumi.js';

const MAX_CAPTURE_SCALE = 1.5;
const PNG_PALETTE_LIMIT = 256;

const fileBytes = new Map<string, Buffer>();

export type CaptureInput = {
  id: string;
  path: string;
  locale: string;
  captionSharedFrom?: string;
};
export type CaptionInput = { locale: string; captureId: string; headline: string; subhead: string };

export function screenshotSlots(
  project: Project,
  stores: Store[],
): Array<{ slot: AssetSlot; size: [number, number] }> {
  const snapshot = loadSnapshot();
  const slots: Array<{ slot: AssetSlot; size: [number, number] }> = [];
  if (stores.includes('apple') && project.platforms.includes('ios')) {
    slots.push({
      slot: 'apple.iphone',
      size: pair(snapshot.implementation_choices.apple_iphone_screenshot_px, 'apple iphone'),
    });
    if (project.identity.ios?.supportsIpad === true) {
      slots.push({
        slot: 'apple.ipad',
        size: pair(snapshot.implementation_choices.apple_ipad_screenshot_px, 'apple ipad'),
      });
    }
  }
  if (stores.includes('google') && project.platforms.includes('android')) {
    slots.push(
      {
        slot: 'play.phone',
        size: pair(snapshot.implementation_choices.play_phone_screenshot_px, 'play phone'),
      },
      {
        slot: 'play.tablet7',
        size: pair(snapshot.implementation_choices.play_tablet7_screenshot_px, 'play tablet 7'),
      },
      {
        slot: 'play.tablet10',
        size: pair(snapshot.implementation_choices.play_tablet10_screenshot_px, 'play tablet 10'),
      },
    );
  }
  return slots;
}

/**
 * Slots a panel HTML file may target when render_screenshots runs: the
 * requested store screenshots (required) plus Apple Creative Assets and the
 * Play feature graphic (optional overrides; kept as before when absent).
 */
export function panelTargets(
  project: Project,
  stores: Store[],
): { slots: Array<{ slot: AssetSlot; size: [number, number] }>; optionalSlots: AssetSlot[] } {
  const snapshot = loadSnapshot();
  const slots = [...screenshotSlots(project, stores)];
  const optionalSlots: AssetSlot[] = [];
  if (stores.includes('apple') && project.platforms.includes('ios')) {
    slots.push(
      {
        slot: 'apple.product_page_header',
        size: pair(
          snapshot.implementation_choices.apple_product_page_header_px,
          'apple product page header',
        ),
      },
      {
        slot: 'apple.search_results',
        size: pair(snapshot.implementation_choices.apple_search_results_px, 'apple search results'),
      },
    );
    optionalSlots.push('apple.product_page_header', 'apple.search_results');
  }
  if (stores.includes('google') && project.platforms.includes('android')) {
    slots.push({
      slot: 'play.feature_graphic',
      size: pair(snapshot.google_play.feature_graphic.px, 'feature graphic'),
    });
    optionalSlots.push('play.feature_graphic');
  }
  return { slots, optionalSlots };
}

export function featureGraphicTargets(): Array<{ slot: AssetSlot; size: [number, number] }> {
  const snapshot = loadSnapshot();
  return [
    {
      slot: 'play.feature_graphic',
      size: pair(snapshot.google_play.feature_graphic.px, 'feature graphic'),
    },
  ];
}

export async function renderScreenshots(input: {
  project: Project;
  stores: Store[];
  captures: CaptureInput[];
  captions: CaptionInput[];
  outputDir: string;
  backend?: 'vector' | 'html';
}): Promise<{ assets: Asset[]; findings: Finding[] }> {
  const snapshot = loadSnapshot();
  const findings: Finding[] = [];
  const assets: Asset[] = [];
  mkdirSync(input.outputDir, { recursive: true });
  const iconPromise = renderStoreIcons(input.project, input.stores, input.outputDir);
  const creativePromise = renderAppleCreativeAssets(
    input.project,
    input.stores,
    input.captures,
    input.captions,
    input.outputDir,
  );
  const slots = screenshotSlots(input.project, input.stores);
  const pending: Array<Promise<{ asset: Asset; findings: Finding[] }>> = [];
  let scene = 0;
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
    findings.push(...captionTasteFindings(caption.headline, caption.subhead));
    const captureScene = scene;
    scene += 1;
    for (const slot of slots) {
      pending.push(
        renderSlot({
          project: input.project,
          capture,
          caption,
          scene: captureScene,
          slot: slot.slot,
          size: slot.size,
          outputDir: input.outputDir,
          backend: input.backend,
        }),
      );
    }
  }
  const [rendered, icons, creatives] = await Promise.all([
    Promise.all(pending),
    iconPromise,
    creativePromise,
  ]);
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
  assets.push(...icons, ...creatives);
  return { assets, findings };
}

function alternateLayout(
  layout: 'split' | 'stacked' | 'immersive',
  slot: 'apple.product_page_header' | 'apple.search_results',
): 'split' | 'stacked' | 'immersive' {
  // Wide headers read best immersive; the 3:2 search creative alternates to stacked.
  if (slot === 'apple.product_page_header') {
    return layout === 'immersive' ? 'split' : 'immersive';
  }
  return layout === 'split' ? 'stacked' : 'split';
}

/**
 * Apple Creative Assets (product page header + Search results) for iOS targets.
 * A single first-hand UI capture and the first authored caption per locale
 * become a brand-led composition inside Apple's safe areas.
 */
async function renderAppleCreativeAssets(
  project: Project,
  stores: Store[],
  captures: CaptureInput[],
  captions: CaptionInput[],
  outputDir: string,
): Promise<Asset[]> {
  if (!stores.includes('apple') || !project.platforms.includes('ios')) {
    return [];
  }
  if (project.design.font.files.length === 0 || captures.length === 0) {
    return [];
  }
  const snapshot = loadSnapshot();
  const specs = snapshot.apple.screenshots.creative_assets;
  const assets: Asset[] = [];
  const locales = [...new Set(captions.map((item) => item.locale))];
  const weights = fontWeights(project.design);
  const fonts = project.design.font.files.map((file) => ({
    name: project.design.font.family,
    data: cachedFile(file.path),
    weight: snapWeight(file.weight),
    style: 'normal' as const,
  }));
  const logoSrc = project.design.logo ? dataUri(cachedFile(project.design.logo.path)) : undefined;

  for (const locale of locales) {
    const caption = captions.find((item) => item.locale === locale && item.headline.trim());
    const capture =
      captures.find((item) => item.id === caption?.captureId && item.locale === locale) ??
      captures.find((item) => item.id === caption?.captureId) ??
      captures.find((item) => (item.captionSharedFrom ?? item.locale) === locale);
    if (!caption || !capture) {
      continue;
    }
    const meta = await sharp(capture.path).metadata();
    const sourceWidth = meta.width ?? 9;
    const sourceHeight = meta.height ?? 19.5;
    const png = await sharp(capture.path)
      .resize(
        Math.min(sourceWidth, 900),
        Math.round((Math.min(sourceWidth, 900) * sourceHeight) / sourceWidth),
        {
          fit: 'inside',
        },
      )
      .png()
      .toBuffer();
    const screenSrc = dataUri(png);

    const placements = [
      {
        slot: 'apple.product_page_header' as const,
        size: pair(snapshot.implementation_choices.apple_product_page_header_px, 'header'),
        safe: specs.product_page_header.safe_area,
        file: 'apple-product-page-header',
      },
      {
        slot: 'apple.search_results' as const,
        size: pair(snapshot.implementation_choices.apple_search_results_px, 'search'),
        safe: specs.search_results.safe_area,
        file: 'apple-search-results',
      },
    ];
    const category = appCategory(`${project.identity.displayName} ${project.description ?? ''}`);
    const preset = categoryStyle(category, project.design);
    for (const placement of placements) {
      const variants: Array<{ name: 'a' | 'b'; layout: typeof preset.layout }> = [
        { name: 'a', layout: preset.layout },
        { name: 'b', layout: alternateLayout(preset.layout, placement.slot) },
      ];
      for (const variant of variants) {
        const tree = creativeTree({
          tokens: project.design,
          category,
          layout: variant.layout,
          sceneIndex: 0,
          width: placement.size[0],
          height: placement.size[1],
          safe: placement.safe,
          headline: caption.headline,
          subhead: caption.subhead,
          brandName: project.identity.displayName,
          logoSrc,
          screenSrc,
          screenWidth: sourceWidth,
          screenHeight: sourceHeight,
          weights,
        });
        const foreground = await renderTakumi(tree, {
          width: placement.size[0],
          height: placement.size[1],
          fonts,
        });
        const base = await backgroundLayer(
          project.design,
          placement.size[0],
          placement.size[1],
          sceneFor(project.design, 0).background,
        );
        const { data, info } = await sharp(base)
          .composite([{ input: foreground, blend: 'over' }])
          .flatten({ background: project.design.color.background })
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const encoded = await encodeScreenshotPng(data, {
          width: info.width,
          height: info.height,
          channels: asChannels(info.channels),
        });
        const destination = path.join(
          outputDir,
          `${placement.file}-${locale}-variant-${variant.name}.png`,
        );
        writeFileSync(destination, encoded);
        assets.push({
          slot: placement.slot,
          locale,
          path: destination,
          sha256: sha256(encoded),
          width: info.width,
          height: info.height,
          format: 'png',
          hasAlpha: false,
          captureIds: [capture.id],
          variant: variant.name,
          variantLabel: `${variant.layout} · ${preset.motif}`,
        });
      }
    }
  }
  return assets;
}

async function renderSlot(input: {
  project: Project;
  capture: CaptureInput;
  caption: CaptionInput;
  scene: number;
  slot: AssetSlot;
  size: [number, number];
  outputDir: string;
  backend?: 'vector' | 'html';
}): Promise<{ asset: Asset; findings: Finding[] }> {
  const rendered = await renderFramed({
    tokens: input.project.design,
    capturePath: input.capture.path,
    scene: input.scene,
    brandName: input.project.identity.displayName,
    category: appCategory(
      `${input.project.identity.displayName} ${input.project.description ?? ''}`,
    ),
    headline: input.caption.headline,
    subhead: input.caption.subhead,
    width: input.size[0],
    height: input.size[1],
    feature: false,
    backend: input.backend,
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
  backend?: 'vector' | 'html';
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
    backend: input.backend,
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
  scene?: number;
  brandName?: string;
  headline: string;
  subhead: string;
  width: number;
  height: number;
  feature: boolean;
  backend?: 'vector' | 'html';
  category?: import('./category.js').AppCategory;
  output: string;
}): Promise<{
  path: string;
  width: number;
  height: number;
  hasAlpha: boolean;
  findings: Finding[];
}> {
  if (input.tokens.font.files.length === 0) {
    throw new Error('Design tokens have no font file');
  }
  if (input.backend === 'html') {
    return renderHtmlFramed({
      tokens: input.tokens,
      capturePath: input.capturePath,
      headline: input.headline,
      subhead: input.subhead,
      width: input.width,
      height: input.height,
      feature: input.feature,
      scene: input.scene,
      brandName: input.brandName,
      category: input.category,
      output: input.output,
    });
  }
  const weights = fontWeights(input.tokens);
  const fonts = input.tokens.font.files.map((file) => ({
    name: input.tokens.font.family,
    data: cachedFile(file.path),
    weight: file.weight as FontWeight,
    style: 'normal' as const,
  }));
  const tree = input.feature
    ? await featureTree(input, weights)
    : await screenshotTree(input, weights);
  const foreground = await renderTakumi(tree.node, {
    width: input.width,
    height: input.height,
    fonts,
  });
  const findings = tree.findings;
  const base = await backgroundLayer(
    input.tokens,
    input.width,
    input.height,
    tree.background ?? input.tokens.color.background,
  );
  const layers = tree.shadow
    ? [{ input: await shadowLayer(tree.shadow, input.width, input.height), blend: 'over' as const }]
    : [];
  const { data, info } = await sharp(base)
    .composite([...layers, { input: foreground, blend: 'over' }])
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

type FontWeight = 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;

function snapWeight(weight: number): FontWeight {
  const allowed: FontWeight[] = [100, 200, 300, 400, 500, 600, 700, 800, 900];
  let best: FontWeight = 400;
  for (const candidate of allowed) {
    if (Math.abs(candidate - weight) < Math.abs(best - weight)) {
      best = candidate;
    }
  }
  return best;
}

type Weights = { headline: number; body: number };
type FramedInput = Parameters<typeof renderFramed>[0];
type ShadowRect = ReturnType<typeof deviceRect> & { blur: number; offsetY: number };
type FramedTree = {
  node: SatoriNode;
  findings: Finding[];
  background?: string;
  shadow?: ShadowRect;
};

async function shadowLayer(rect: ShadowRect, width: number, height: number): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${rect.left}" y="${rect.top + rect.offsetY}" width="${rect.width}" height="${rect.height}" rx="${rect.radius}" fill="rgba(0,0,0,0.26)"/></svg>`;
  return sharp(Buffer.from(svg)).blur(rect.blur).png().toBuffer();
}

function fontWeights(tokens: DesignTokens): Weights {
  const available = tokens.font.files.map((file) => file.weight);
  const closest = (target: number) =>
    available.reduce((best, weight) =>
      Math.abs(weight - target) < Math.abs(best - target) ? weight : best,
    );
  return { headline: closest(700), body: closest(500) };
}

async function screenshotTree(input: FramedInput, weights: Weights): Promise<FramedTree> {
  const findings: Finding[] = [];
  const baseScene = sceneFor(input.tokens, input.scene ?? 0);
  const style = categoryStyle(input.category ?? 'utility', input.tokens);
  const fieldText = readableOn(style.from, [
    baseScene.text,
    input.tokens.color.text,
    input.tokens.color.surface,
  ]);
  let highlight = baseScene.highlight;
  if (contrast(highlight, style.from) < 1.25) {
    highlight = input.tokens.color.accent;
  }
  if (contrast(highlight, style.from) < 1.25) {
    highlight = fieldText;
  }
  const scene = {
    ...baseScene,
    background: style.from,
    text: fieldText,
    highlight,
    highlightText: readableOn(highlight, [fieldText, '#111111', '#FFFFFF']),
  };
  let screenSrc: string | undefined;
  let geometry = storyGeometry(input.width, input.height, 9, 19.5);
  if (input.capturePath) {
    const meta = await sharp(input.capturePath).metadata();
    const sourceWidth = meta.width ?? 1;
    const sourceHeight = meta.height ?? 1;
    geometry = storyGeometry(input.width, input.height, sourceWidth, sourceHeight);
    if (geometry.screenWidth / sourceWidth > MAX_CAPTURE_SCALE) {
      findings.push(upscaleFinding());
    }
    const png = await sharp(input.capturePath)
      .resize(geometry.screenWidth, geometry.screenHeight, { fit: 'fill' })
      .png()
      .toBuffer();
    screenSrc = dataUri(png);
  }
  const showBrand = (input.scene ?? 0) === 0 && input.brandName;
  const node = storyTree({
    tokens: input.tokens,
    scene,
    geometry,
    width: input.width,
    height: input.height,
    headline: input.headline,
    subhead: input.subhead,
    headlineWeight: weights.headline,
    bodyWeight: weights.body,
    ...(screenSrc ? { screenSrc } : {}),
    ...(showBrand
      ? {
          brand: {
            name: input.brandName ?? '',
            ...(input.tokens.logo ? { logoSrc: dataUri(cachedFile(input.tokens.logo.path)) } : {}),
          },
        }
      : {}),
  });
  return {
    node,
    findings,
    ...(input.tokens.backgroundOverride
      ? {}
      : { background: `linear-gradient(135deg, ${style.from} 0%, ${style.to} 100%)` }),
    ...(screenSrc
      ? {
          shadow: {
            ...deviceRect(input.width, geometry),
            blur: Math.max(1, Math.round(geometry.unit * 0.05)),
            offsetY: Math.round(geometry.unit * 0.045),
          },
        }
      : {}),
  };
}

async function featureTree(input: FramedInput, weights: Weights): Promise<FramedTree> {
  const box = featureGraphicBox(input.width, input.height);
  const findings: Finding[] = [];
  let captureNode: SatoriNode | undefined;
  if (input.capturePath) {
    const meta = await sharp(input.capturePath).metadata();
    const fitted = containedSize(
      meta.width ?? 1,
      meta.height ?? 1,
      input.width - box.paddingX * 2,
      Math.round((input.height - box.paddingY * 2) * 0.72),
      MAX_CAPTURE_SCALE,
    );
    if (fitted.capped) {
      findings.push(upscaleFinding());
    }
    const png = await sharp(input.capturePath)
      .resize(fitted.width, fitted.height, { fit: 'fill' })
      .png()
      .toBuffer();
    captureNode = {
      type: 'img',
      props: {
        src: dataUri(png),
        width: fitted.width,
        height: fitted.height,
        style: { width: fitted.width, height: fitted.height },
      },
    };
  }
  const node = frameTree({
    tokens: input.tokens,
    headline: input.headline,
    subhead: input.subhead,
    captureNode,
    paddingX: box.paddingX,
    paddingY: box.paddingY,
    weights,
  });
  return { node, findings };
}

function upscaleFinding(): Finding {
  return finding({
    id: 'asset.capture.upscale',
    severity: 'warning',
    store: 'project',
    stage: 'assets',
    message: `Capture would need more than ${MAX_CAPTURE_SCALE}× scaling. It was capped and letterboxed.`,
    fix: 'Provide a capture closer to the store pixel size.',
  });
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
  weights: Weights;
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
                fontWeight: input.weights.headline,
                letterSpacing: -1.5,
                color: input.tokens.color.text,
                fontFamily: input.tokens.font.family,
              },
              children: stripEmphasis(input.headline),
            },
          },
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                fontSize: 32,
                fontWeight: input.weights.body,
                color: input.tokens.color.secondary,
                fontFamily: input.tokens.font.family,
              },
              children: stripEmphasis(input.subhead),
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

function captionTasteFindings(headline: string, subhead: string): Finding[] {
  const findings: Finding[] = [];
  const headlineWords = stripEmphasis(headline).trim().split(/\s+/).filter(Boolean);
  const emphasisCount = (headline.match(/\*[^*]+\*/g) ?? []).length;
  if (emphasisCount !== 1) {
    findings.push(
      finding({
        id: 'asset.caption.no_emphasis',
        severity: 'warning',
        store: 'both',
        stage: 'assets',
        field: 'headline',
        message:
          'Headline should wrap exactly one key word in *asterisks* so the renderer can highlight it.',
        fix: 'Rewrite as a 2-5 word benefit with one *emphasized* word.',
      }),
    );
  }
  if (headlineWords.length < 2 || headlineWords.length > 5) {
    findings.push(
      finding({
        id: 'asset.caption.headline_length',
        severity: 'warning',
        store: 'both',
        stage: 'assets',
        field: 'headline',
        message: `Headline is ${headlineWords.length} words. Store captions read as a 2-5 word benefit.`,
        fix: 'Shorten or expand the headline to 2-5 words.',
      }),
    );
  }
  const subheadWords = stripEmphasis(subhead).trim().split(/\s+/).filter(Boolean);
  if (subheadWords.length > 7) {
    findings.push(
      finding({
        id: 'asset.caption.subhead_length',
        severity: 'warning',
        store: 'both',
        stage: 'assets',
        field: 'subhead',
        message: `Subhead is ${subheadWords.length} words. Keep it to at most 7 words the screenshot proves.`,
        fix: 'Cut the subhead to one concrete line of 7 words or fewer.',
      }),
    );
  }
  return findings;
}

function captionPolicyFindings(headline: string, subhead: string): Finding[] {
  const findings: Finding[] = [];
  const fields = [
    ['headline', headline],
    ['subhead', subhead],
  ] as const;
  for (const [field, value] of fields) {
    const hit = assetPolicyHits(stripEmphasis(value));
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
        message: `Screenshot caption ${field} contains "${hit}", which violates store asset best practices (no ranking/price claims, discounts, URLs, copyright symbols, other platform names, or Apple-designated recognitions).`,
        fix: 'Remove the prohibited claim, price, URL, copyright symbol, platform reference, or award from the caption.',
      }),
    );
  }
  return findings;
}

async function backgroundLayer(
  tokens: DesignTokens,
  width: number,
  height: number,
  color: string,
): Promise<Buffer> {
  if (tokens.backgroundOverride) {
    return sharp(tokens.backgroundOverride.path)
      .resize(width, height, { fit: 'cover', position: 'centre' })
      .flatten({ background: tokens.color.background })
      .removeAlpha()
      .png()
      .toBuffer();
  }
  const gradient = /^linear-gradient\(135deg, (#[0-9a-fA-F]{6}) 0%, (#[0-9a-fA-F]{6}) 100%\)$/.exec(
    color.trim(),
  );
  if (gradient) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${gradient[1]}"/><stop offset="1" stop-color="${gradient[2]}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
  }
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: color,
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

/**
 * Store icons for both platforms, generated from the hinted Play icon or the app logo.
 * A source smaller than the target is never upscaled: the blocker stays so the user
 * is told, rather than shipping a blurry icon.
 */
async function renderStoreIcons(
  project: Project,
  stores: Store[],
  outputDir: string,
): Promise<Asset[]> {
  const snapshot = loadSnapshot();
  const assets: Asset[] = [];
  const locale = project.locales[0] ?? 'en-US';
  const logo = project.design.logo?.path;
  if (stores.includes('google') && project.platforms.includes('android')) {
    const [width, height] = pair(snapshot.google_play.icon.px, 'play icon');
    const hinted = project.storeHints.playIcon
      ? path.resolve(project.root, project.storeHints.playIcon)
      : undefined;
    const source = hinted && existsSync(hinted) ? hinted : logo;
    const icon = source
      ? await normalizeIcon({
          source,
          slot: 'play.icon',
          locale,
          width,
          height,
          alpha: true,
          background: project.design.color.background,
          destination: path.join(outputDir, 'play-icon.png'),
        })
      : undefined;
    if (icon?.asset) {
      assets.push(icon.asset);
    }
  }
  if (stores.includes('apple') && project.platforms.includes('ios') && logo) {
    const [width, height] = pair(
      snapshot.implementation_choices.apple_app_store_icon_px,
      'app store icon',
    );
    const icon = await normalizeIcon({
      source: logo,
      slot: 'apple.icon',
      locale,
      width,
      height,
      alpha: false,
      background: project.design.color.background,
      destination: path.join(outputDir, 'app-store-icon.png'),
    });
    if (icon.asset) {
      assets.push(icon.asset);
    }
  }
  return assets;
}

async function normalizeIcon(input: {
  source: string;
  slot: AssetSlot;
  locale: string;
  width: number;
  height: number;
  alpha: boolean;
  background: string;
  destination: string;
}): Promise<{ asset?: Asset; sourceWidth: number; sourceHeight: number }> {
  const meta = await sharp(input.source).metadata();
  const sourceWidth = meta.width ?? 0;
  const sourceHeight = meta.height ?? 0;
  if (Math.min(sourceWidth, sourceHeight) < Math.min(input.width, input.height)) {
    return { sourceWidth, sourceHeight };
  }
  const resized = sharp(input.source).resize(input.width, input.height, {
    // Opaque store icons must fill the canvas (Apple masks the corners itself).
    // Transparent Play icons keep their own rounded silhouette on transparency.
    fit: input.alpha ? 'contain' : 'cover',
    background: input.alpha ? { r: 0, g: 0, b: 0, alpha: 0 } : input.background,
  });
  const bytes = input.alpha
    ? await resized.ensureAlpha().png({ compressionLevel: 9 }).toBuffer()
    : await resized
        .flatten({ background: input.background })
        .removeAlpha()
        .png({ compressionLevel: 9 })
        .toBuffer();
  writeFileSync(input.destination, bytes);
  return {
    sourceWidth,
    sourceHeight,
    asset: {
      slot: input.slot,
      locale: input.locale,
      path: input.destination,
      sha256: sha256(bytes),
      width: input.width,
      height: input.height,
      format: 'png',
      hasAlpha: input.alpha,
      captureIds: [],
    },
  };
}
