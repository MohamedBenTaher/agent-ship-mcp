import type { DesignTokens } from '../domain.js';
import { type AppCategory, type CategoryStyle, categoryStyle } from './category.js';
import { contrast, fitHeadlineSize, type SatoriNode, sceneFor, stripEmphasis } from './story.js';

type Segment = { text: string; emphasis: boolean };

export type CreativeWeights = { headline: number; body: number };

export type CreativeInput = {
  tokens: DesignTokens;
  category?: AppCategory;
  /** Layout override for variants; defaults to the category preset. */
  layout?: CategoryStyle['layout'];
  sceneIndex: number;
  width: number;
  height: number;
  safe: { x: number; y: number; width: number; height: number };
  headline: string;
  subhead: string;
  brandName?: string;
  logoSrc?: string;
  screenSrc?: string;
  screenWidth?: number;
  screenHeight?: number;
  weights: CreativeWeights;
};

/**
 * Apple Creative Assets composition. Every critical element — brand, benefit
 * text and the device showing real UI — is placed inside the template's safe
 * area so it survives cropping across devices and orientations. Category style
 * presets control the background field and supporting motif.
 */
export function creativeTree(input: CreativeInput): SatoriNode {
  const scene = sceneFor(input.tokens, input.sceneIndex);
  const style = categoryStyle(input.category ?? 'utility', input.tokens);
  const { safe } = input;
  const brandSize = Math.round(safe.height * 0.075);
  const headlineSize = Math.round(safe.height * 0.185);
  const subheadSize = Math.round(safe.height * 0.072);
  const gap = Math.round(safe.width * 0.05);
  const ink = contrast(scene.text, style.to) >= 4.5 ? scene.text : onDark(style.to);

  const layout = input.layout ?? style.layout;
  const deviceHeight = Math.round(
    safe.height * (layout === 'stacked' ? 0.62 : layout === 'immersive' ? 0.98 : 0.95),
  );
  const sourceW = input.screenWidth ?? 9;
  const sourceH = input.screenHeight ?? 19.5;
  let deviceWidth = Math.round((deviceHeight * sourceW) / sourceH);
  const maxDeviceWidth = Math.round(
    safe.width * (layout === 'stacked' ? 0.62 : layout === 'immersive' ? 0.52 : 0.44),
  );
  if (deviceWidth > maxDeviceWidth) {
    deviceWidth = maxDeviceWidth;
  }
  const screenHeight = Math.min(deviceHeight, Math.round((deviceWidth * sourceH) / sourceW));
  const screenWidth = deviceWidth;
  const copyWidth = Math.max(
    160,
    layout === 'stacked' ? safe.width : safe.width - (input.screenSrc ? deviceWidth + gap : 0),
  );
  const fittedHeadlineSize = fitHeadlineSize(input.headline, headlineSize, copyWidth, 2);

  const copyChildren: SatoriNode[] = [];
  if (input.brandName) {
    const brand: SatoriNode[] = [];
    if (input.logoSrc) {
      const logoSize = Math.round(brandSize * 1.5);
      brand.push({
        type: 'img',
        props: {
          src: input.logoSrc,
          width: logoSize,
          height: logoSize,
          style: {
            width: logoSize,
            height: logoSize,
            borderRadius: Math.round(logoSize * 0.24),
          },
        },
      });
    }
    brand.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          fontSize: brandSize,
          fontWeight: input.weights.body,
          letterSpacing: Math.round(brandSize * 0.14),
          textTransform: 'uppercase',
          color: ink,
          opacity: 0.82,
          fontFamily: input.tokens.font.family,
        },
        children: input.brandName,
      },
    });
    copyChildren.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: Math.round(brandSize * 0.65),
          marginBottom: Math.round(brandSize * 0.55),
        },
        children: brand,
      },
    });
  }

  copyChildren.push({
    type: 'div',
    props: {
      style: {
        display: 'flex',
        width: Math.round(fittedHeadlineSize * 0.65),
        height: Math.max(6, Math.round(fittedHeadlineSize * 0.08)),
        borderRadius: 999,
        backgroundColor: scene.highlight,
        marginBottom: Math.round(fittedHeadlineSize * 0.22),
      },
      children: [],
    },
  });

  const words = parseEmphasis(input.headline).flatMap((segment) =>
    segment.text
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => ({ text: word, emphasis: segment.emphasis })),
  );
  const pad = Math.round(fittedHeadlineSize * 0.14);
  copyChildren.push({
    type: 'div',
    props: {
      style: {
        display: 'flex',
        flexWrap: 'wrap',
        columnGap: Math.round(headlineSize * 0.22),
        rowGap: Math.round(headlineSize * 0.08),
        fontFamily: input.tokens.font.family,
        fontWeight: input.weights.headline,
        fontSize: fittedHeadlineSize,
        lineHeight: 1.02,
        letterSpacing: -Math.round(headlineSize * 0.025),
        color: ink,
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
                borderRadius: Math.round(headlineSize * 0.16),
              }
            : { display: 'flex' },
          children: word.text,
        },
      })),
    },
  });

  if (input.subhead) {
    copyChildren.push({
      type: 'div',
      props: {
        style: {
          display: 'flex',
          marginTop: Math.round(subheadSize * 0.75),
          fontFamily: input.tokens.font.family,
          fontWeight: input.weights.body,
          fontSize: subheadSize,
          lineHeight: 1.3,
          color: ink,
          opacity: 0.82,
        },
        children: stripEmphasis(input.subhead),
      },
    });
  }

  const safeChildren: SatoriNode[] = [
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          flexGrow: layout === 'stacked' ? 0 : 1,
          minWidth: 0,
        },
        children: copyChildren,
      },
    },
  ];
  if (input.screenSrc) {
    const bezel = Math.max(6, Math.round(deviceWidth * 0.028));
    const outerRadius = Math.round(deviceWidth * 0.14);
    const deviceChildren: SatoriNode[] = [];
    if (style.deviceCard) {
      deviceChildren.push({
        type: 'div',
        props: {
          style: {
            position: 'absolute',
            left: -Math.round(deviceWidth * 0.07),
            top: Math.round(deviceHeight * 0.035),
            width: deviceWidth,
            height: deviceHeight,
            borderRadius: outerRadius,
            backgroundColor: scene.highlight,
            opacity: 0.55,
          },
          children: [],
        },
      });
    }
    deviceChildren.push({
      type: 'div',
      props: {
        style: {
          position: 'relative',
          display: 'flex',
          padding: bezel,
          borderRadius: outerRadius,
          backgroundColor: '#0C0C0D',
          border: `${Math.max(2, Math.round(safe.width * 0.0012))}px solid rgba(255,255,255,0.18)`,
        },
        children: [
          {
            type: 'img',
            props: {
              src: input.screenSrc,
              width: screenWidth,
              height: screenHeight,
              style: {
                width: screenWidth,
                height: screenHeight,
                borderRadius: outerRadius - bezel,
              },
            },
          },
        ],
      },
    });
    const deviceBlock: SatoriNode = {
      type: 'div',
      props: {
        style: { display: 'flex', position: 'relative' },
        children: deviceChildren,
      },
    };
    safeChildren.push(
      layout === 'stacked'
        ? {
            type: 'div',
            props: {
              style: { display: 'flex', width: '100%', justifyContent: 'center' },
              children: [deviceBlock],
            },
          }
        : deviceBlock,
    );
  }

  const children: SatoriNode[] = [
    motifNode(style.motif, input, scene.highlight),
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          position: 'absolute',
          left: safe.x,
          top: safe.y,
          width: safe.width,
          height: safe.height,
          alignItems: 'center',
          ...(layout === 'stacked'
            ? { flexDirection: 'column', justifyContent: 'center', alignItems: 'stretch' }
            : {}),
          gap,
        },
        children: safeChildren,
      },
    },
  ];

  return {
    type: 'div',
    props: {
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: input.tokens.font.family,
        backgroundImage: `linear-gradient(135deg, ${style.from} 0%, ${style.to} 100%)`,
      },
      children,
    },
  };
}

function onDark(background: string): string {
  return contrast('#FFFFFF', background) >= contrast('#111111', background) ? '#FFFFFF' : '#111111';
}

/** Category motif in the auxiliary area. The safe area stays uncluttered. */
function motifNode(
  motif: string,
  input: {
    width: number;
    height: number;
    safe: { x: number; y: number; width: number; height: number };
  },
  accent: string,
): SatoriNode {
  const { width, height, safe } = input;
  const children: SatoriNode[] = [];
  const circle = (left: number, top: number, size: number, opacity: number): SatoriNode => ({
    type: 'div',
    props: {
      style: {
        position: 'absolute',
        left,
        top,
        width: size,
        height: size,
        borderRadius: '50%',
        backgroundColor: accent,
        opacity,
      },
      children: [],
    },
  });
  const line = (
    left: number,
    top: number,
    lineWidth: number,
    lineHeight: number,
    opacity: number,
  ): SatoriNode => ({
    type: 'div',
    props: {
      style: {
        position: 'absolute',
        left,
        top,
        width: lineWidth,
        height: lineHeight,
        borderRadius: lineHeight,
        backgroundColor: accent,
        opacity,
      },
      children: [],
    },
  });
  switch (motif) {
    case 'ledger':
      for (let i = 0; i < 4; i += 1) {
        children.push(
          line(
            Math.round(width * 0.05),
            Math.round(height * 0.82 + i * (height * 0.035)),
            Math.round(width * (0.22 - i * 0.03)),
            Math.max(4, Math.round(height * 0.006)),
            0.18 - i * 0.025,
          ),
        );
      }
      break;
    case 'route':
      children.push(
        circle(Math.round(width * 0.06), Math.round(height * 0.12), Math.round(height * 0.03), 0.6),
        circle(Math.round(width * 0.12), Math.round(height * 0.2), Math.round(height * 0.016), 0.5),
        circle(Math.round(width * 0.2), Math.round(height * 0.16), Math.round(height * 0.016), 0.4),
        circle(Math.round(width * 0.26), Math.round(height * 0.24), Math.round(height * 0.03), 0.6),
      );
      break;
    case 'cards':
      children.push(
        line(
          Math.round(width * 0.05),
          Math.round(height * 0.78),
          Math.round(width * 0.16),
          Math.round(height * 0.11),
          0.16,
        ),
        line(
          Math.round(width * 0.07),
          Math.round(height * 0.72),
          Math.round(width * 0.16),
          Math.round(height * 0.11),
          0.22,
        ),
      );
      break;
    case 'pulse': {
      const points = [0.08, 0.1, 0.12, 0.09, 0.14, 0.11, 0.16, 0.1, 0.18, 0.13, 0.2, 0.16];
      for (let i = 0; i < points.length - 1; i += 1) {
        children.push(
          line(
            Math.round(width * points[i]!),
            Math.round(height * (0.84 + (i % 2 === 0 ? -0.03 : 0.03))),
            Math.round(width * 0.012),
            Math.max(4, Math.round(height * 0.006)),
            0.4,
          ),
        );
      }
      break;
    }
    case 'steam':
      for (let i = 0; i < 3; i += 1) {
        children.push(
          line(
            Math.round(width * 0.08 + i * (width * 0.025)),
            Math.round(height * (0.08 + (i % 2) * 0.03)),
            Math.max(4, Math.round(width * 0.004)),
            Math.round(height * 0.12),
            0.22 - i * 0.04,
          ),
        );
      }
      break;
    case 'grid':
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 3; col += 1) {
          children.push(
            line(
              Math.round(width * (0.06 + col * 0.04)),
              Math.round(height * (0.75 + row * 0.09)),
              Math.round(width * 0.026),
              Math.round(height * 0.06),
              0.2,
            ),
          );
        }
      }
      break;
    case 'spark':
      children.push(
        circle(Math.round(width * 0.1), Math.round(height * 0.15), Math.round(height * 0.1), 0.18),
        circle(
          Math.round(width * 0.16),
          Math.round(height * 0.28),
          Math.round(height * 0.05),
          0.24,
        ),
        circle(
          Math.round(width * 0.07),
          Math.round(height * 0.32),
          Math.round(height * 0.035),
          0.3,
        ),
      );
      break;
    default:
      children.push(
        circle(
          Math.round(width - safe.width * 0.35),
          Math.round(-safe.height * 0.4),
          Math.round(safe.width * 0.8),
          0.16,
        ),
      );
  }
  return { type: 'div', props: { children } };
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
