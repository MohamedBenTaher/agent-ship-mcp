import type { DesignTokens } from '../domain.js';

export type SatoriNode = {
  type: string;
  props: Record<string, unknown>;
};

/** One slide's colors. Every pair is picked for contrast, not taken on trust. */
export type Scene = {
  background: string;
  text: string;
  highlight: string;
  highlightText: string;
};

export type StoryGeometry = {
  unit: number;
  paddingX: number;
  paddingTop: number;
  deviceTop: number;
  deviceWidth: number;
  bezel: number;
  screenWidth: number;
  screenHeight: number;
};

type Segment = { text: string; emphasis: boolean };

const INK = '#111111';
const WHITE = '#FFFFFF';
const BODY_CONTRAST = 4.5;
const SURFACE_SEPARATION = 1.25;

/**
 * Slides cycle through the brand palette so a row of screenshots reads as a
 * set with rhythm instead of one flat colour repeated.
 */
export function sceneFor(tokens: DesignTokens, index: number): Scene {
  const palette = unique([
    tokens.color.primary,
    tokens.color.background,
    tokens.color.accent,
    tokens.color.text,
  ]);
  const background = palette[index % palette.length] ?? tokens.color.background;
  const text = readableOn(background, [
    tokens.color.text,
    tokens.color.surface,
    tokens.color.background,
  ]);
  const highlightCandidates = unique([
    tokens.color.accent,
    tokens.color.primary,
    tokens.color.surface,
    tokens.color.background,
    tokens.color.text,
  ]).filter((color) => contrast(color, background) >= SURFACE_SEPARATION);
  for (const highlight of highlightCandidates) {
    const highlightText = readableOn(highlight, [text, tokens.color.text, tokens.color.surface]);
    if (contrast(highlightText, highlight) >= BODY_CONTRAST) {
      return { background, text, highlight, highlightText };
    }
  }
  return { background, text, highlight: text, highlightText: background };
}

export function storyGeometry(
  width: number,
  height: number,
  captureWidth: number,
  captureHeight: number,
): StoryGeometry {
  const unit = Math.round(Math.min(width, height * 0.46));
  const deviceTop = Math.round(height * 0.3);
  const bottomLimit = Math.round(height * 0.97);
  let deviceWidth = Math.round(unit * 0.76);
  let bezel = Math.max(6, Math.round(deviceWidth * 0.032));
  let screenWidth = deviceWidth - bezel * 2;
  let screenHeight = Math.round((screenWidth * captureHeight) / captureWidth);
  // A tall capture must still fit: shrink the device instead of clipping it.
  if (deviceTop + bezel * 2 + screenHeight > bottomLimit) {
    const scale = (bottomLimit - deviceTop) / (screenHeight + bezel * 2);
    deviceWidth = Math.max(48, Math.floor(deviceWidth * scale));
    bezel = Math.max(6, Math.round(deviceWidth * 0.032));
    screenWidth = deviceWidth - bezel * 2;
    screenHeight = Math.round((screenWidth * captureHeight) / captureWidth);
  }
  return {
    unit,
    paddingX: Math.round(width * 0.08),
    paddingTop: Math.round(height * 0.07),
    deviceTop,
    deviceWidth,
    bezel,
    screenWidth,
    screenHeight,
  };
}

/** Shrink a headline until it fits the text column in at most maxLines lines. */
export function fitHeadlineSize(
  headline: string,
  size: number,
  maxWidth: number,
  maxLines = 2,
): number {
  const words = stripEmphasis(headline).split(/\s+/).filter(Boolean);
  if (words.length === 0 || maxWidth <= 0) {
    return size;
  }
  const longest = Math.max(...words.map((word) => word.length));
  const byLongestWord = Math.floor(maxWidth / Math.max(1, longest * 0.62));
  let fitted = Math.max(12, Math.min(size, byLongestWord));
  const linesFor = (candidate: number): number => {
    const perLine = Math.max(4, Math.floor(maxWidth / (candidate * 0.52)));
    let lines = 1;
    let lineLength = 0;
    for (const word of words) {
      const wordLength = word.length + 1;
      if (lineLength > 0 && lineLength + wordLength > perLine) {
        lines += 1;
        lineLength = 0;
      }
      lineLength += wordLength;
    }
    return lines;
  };
  let guard = 0;
  while (linesFor(fitted) > maxLines && fitted > size * 0.42 && guard < 16) {
    fitted = Math.round(fitted * 0.92);
    guard += 1;
  }
  return Math.max(12, fitted);
}

export function stripEmphasis(value: string): string {
  return value.replaceAll('*', '');
}

export function storyTree(input: {
  tokens: DesignTokens;
  scene: Scene;
  geometry: StoryGeometry;
  width: number;
  height: number;
  headline: string;
  subhead: string;
  headlineWeight: number;
  bodyWeight: number;
  screenSrc?: string;
  brand?: { name: string; logoSrc?: string };
}): SatoriNode {
  const { geometry, scene, tokens } = input;
  const family = tokens.font.family;
  const headlineSize = Math.round(geometry.unit * 0.1);
  const subheadSize = Math.round(headlineSize * 0.4);
  const textWidth = Math.min(input.width - geometry.paddingX * 2, Math.round(geometry.unit * 0.9));
  const copy: SatoriNode[] = [];
  if (input.brand) {
    copy.push(brandRow(input.brand, family, input.bodyWeight, scene, geometry.unit));
  }
  copy.push(
    headlineNode(
      input.headline,
      fitHeadlineSize(input.headline, headlineSize, textWidth),
      input.headlineWeight,
      family,
      scene,
      textWidth,
    ),
  );
  if (input.subhead) {
    copy.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          justifyContent: 'center',
          textAlign: 'center',
          maxWidth: Math.round(textWidth * 0.86),
          marginTop: Math.round(headlineSize * 0.32),
          fontFamily: family,
          fontWeight: input.bodyWeight,
          fontSize: subheadSize,
          lineHeight: 1.3,
          color: scene.text,
          opacity: 0.78,
        },
        children: stripEmphasis(input.subhead),
      },
    });
  }
  const children: SatoriNode[] = [
    glow(input.width, geometry),
    {
      type: 'div',
      props: {
        style: {
          position: 'absolute',
          top: geometry.paddingTop,
          left: geometry.paddingX,
          width: input.width - geometry.paddingX * 2,
          height: geometry.deviceTop - geometry.paddingTop - Math.round(geometry.unit * 0.05),
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-start',
        },
        children: copy,
      },
    },
  ];
  if (input.screenSrc) {
    children.push(device(input.screenSrc, input.width, geometry));
  }
  return {
    type: 'div',
    props: {
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: 'transparent',
      },
      children,
    },
  };
}

function headlineNode(
  headline: string,
  size: number,
  weight: number,
  family: string,
  scene: Scene,
  maxWidth: number,
): SatoriNode {
  const words = parseEmphasis(headline).flatMap((segment) =>
    segment.text
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => ({ text: word, emphasis: segment.emphasis })),
  );
  const pad = Math.round(size * 0.12);
  return {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        maxWidth,
        columnGap: Math.round(size * 0.24),
        rowGap: Math.round(size * 0.06),
        fontFamily: family,
        fontWeight: weight,
        fontSize: size,
        lineHeight: 1.04,
        letterSpacing: -Math.round(size * 0.025),
        color: scene.text,
      },
      children: words.map((word) => ({
        type: 'div',
        props: {
          style: word.emphasis
            ? {
                display: 'flex',
                backgroundColor: scene.highlight,
                color: scene.highlightText,
                paddingLeft: pad,
                paddingRight: pad,
                borderRadius: Math.round(size * 0.16),
              }
            : { display: 'flex' },
          children: word.text,
        },
      })),
    },
  };
}

function brandRow(
  brand: { name: string; logoSrc?: string },
  family: string,
  weight: number,
  scene: Scene,
  unit: number,
): SatoriNode {
  const logoSize = Math.round(unit * 0.07);
  const children: SatoriNode[] = [];
  if (brand.logoSrc) {
    children.push({
      type: 'img',
      props: {
        src: brand.logoSrc,
        width: logoSize,
        height: logoSize,
        style: { width: logoSize, height: logoSize, borderRadius: Math.round(logoSize * 0.24) },
      },
    });
  }
  children.push({
    type: 'div',
    props: {
      style: {
        display: 'flex',
        fontFamily: family,
        fontWeight: weight,
        fontSize: Math.round(unit * 0.04),
        color: scene.text,
      },
      children: brand.name,
    },
  });
  return {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: Math.round(unit * 0.018),
        marginBottom: Math.round(unit * 0.035),
      },
      children,
    },
  };
}

/**
 * Where the device sits, so the caller can paint a raster drop shadow under it.
 * The shadow is painted as a raster layer outside the tree (kept renderer-agnostic).
 */
export function deviceRect(
  canvasWidth: number,
  geometry: StoryGeometry,
): { left: number; top: number; width: number; height: number; radius: number } {
  return {
    left: Math.round((canvasWidth - geometry.deviceWidth) / 2),
    top: geometry.deviceTop,
    width: geometry.deviceWidth,
    height: geometry.screenHeight + geometry.bezel * 2,
    radius: Math.round(geometry.deviceWidth * 0.15),
  };
}

function device(src: string, canvasWidth: number, geometry: StoryGeometry): SatoriNode {
  const rect = deviceRect(canvasWidth, geometry);
  const outerRadius = rect.radius;
  return {
    type: 'div',
    props: {
      style: {
        position: 'absolute',
        top: rect.top,
        left: rect.left,
        display: 'flex',
        padding: geometry.bezel,
        borderRadius: outerRadius,
        backgroundColor: '#0C0C0D',
        border: `${Math.max(2, Math.round(geometry.unit * 0.003))}px solid rgba(255, 255, 255, 0.16)`,
      },
      children: [
        {
          type: 'img',
          props: {
            src,
            width: geometry.screenWidth,
            height: geometry.screenHeight,
            style: {
              width: geometry.screenWidth,
              height: geometry.screenHeight,
              borderRadius: outerRadius - geometry.bezel,
            },
          },
        },
      ],
    },
  };
}

function glow(canvasWidth: number, geometry: StoryGeometry): SatoriNode {
  const size = Math.round(canvasWidth * 1.3);
  return {
    type: 'div',
    props: {
      style: {
        position: 'absolute',
        left: Math.round((canvasWidth - size) / 2),
        top: geometry.deviceTop - Math.round(size * 0.3),
        width: size,
        height: size,
        display: 'flex',
        backgroundImage:
          'radial-gradient(closest-side, rgba(255, 255, 255, 0.3), rgba(255, 255, 255, 0))',
      },
      children: [],
    },
  };
}

function parseEmphasis(value: string): Segment[] {
  const segments: Segment[] = [];
  for (const [index, part] of value.split('*').entries()) {
    if (part.trim().length > 0) {
      segments.push({ text: part, emphasis: index % 2 === 1 });
    }
  }
  return segments;
}

export function readableOn(background: string, preferred: string[]): string {
  for (const color of preferred) {
    if (contrast(color, background) >= BODY_CONTRAST) {
      return color;
    }
  }
  return contrast(INK, background) >= contrast(WHITE, background) ? INK : WHITE;
}

function unique(colors: string[]): string[] {
  const seen = new Set<string>();
  return colors.filter((color) => {
    const key = color.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function contrast(left: string, right: string): number {
  const a = luminance(left);
  const b = luminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function luminance(hex: string): number {
  const digits = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => {
    const value = Number.parseInt(digits.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}
