import type { DesignTokens } from '../domain.js';
import { type SatoriNode, sceneFor, stripEmphasis } from './story.js';

type Segment = { text: string; emphasis: boolean };

export type CreativeWeights = { headline: number; body: number };

export type CreativeInput = {
  tokens: DesignTokens;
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
 * area so it survives cropping across devices and orientations.
 */
export function creativeTree(input: CreativeInput): SatoriNode {
  const scene = sceneFor(input.tokens, input.sceneIndex);
  const { safe } = input;
  const brandSize = Math.round(safe.height * 0.072);
  const headlineSize = Math.round(safe.height * 0.17);
  const subheadSize = Math.round(safe.height * 0.072);
  const gap = Math.round(safe.width * 0.045);

  const deviceHeight = Math.round(safe.height * 0.9);
  const sourceW = input.screenWidth ?? 9;
  const sourceH = input.screenHeight ?? 19.5;
  let deviceWidth = Math.round((deviceHeight * sourceW) / sourceH);
  const maxDeviceWidth = Math.round(safe.width * 0.42);
  if (deviceWidth > maxDeviceWidth) {
    deviceWidth = maxDeviceWidth;
  }
  const screenHeight = Math.min(deviceHeight, Math.round((deviceWidth * sourceH) / sourceW));
  const screenWidth = deviceWidth;

  const copyChildren: SatoriNode[] = [];
  if (input.brandName) {
    const brand: SatoriNode[] = [];
    if (input.logoSrc) {
      const logoSize = Math.round(brandSize * 1.45);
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
          letterSpacing: Math.round(brandSize * 0.12),
          textTransform: 'uppercase',
          color: scene.text,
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
          marginBottom: Math.round(brandSize * 0.7),
        },
        children: brand,
      },
    });
  }

  const words = parseEmphasis(input.headline).flatMap((segment) =>
    segment.text
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => ({ text: word, emphasis: segment.emphasis })),
  );
  const pad = Math.round(headlineSize * 0.14);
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
        fontSize: headlineSize,
        lineHeight: 1.02,
        letterSpacing: -Math.round(headlineSize * 0.025),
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
          color: scene.text,
          opacity: 0.8,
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
          flexGrow: 1,
          minWidth: 0,
        },
        children: copyChildren,
      },
    },
  ];
  if (input.screenSrc) {
    const bezel = Math.max(6, Math.round(deviceWidth * 0.03));
    const outerRadius = Math.round(deviceWidth * 0.14);
    safeChildren.push({
      type: 'div',
      props: {
        style: {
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
  }

  const children: SatoriNode[] = [
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          position: 'absolute',
          top: -Math.round(input.width * 0.2),
          right: -Math.round(input.width * 0.1),
          width: Math.round(input.width * 0.55),
          height: Math.round(input.width * 0.55),
          borderRadius: '50%',
          backgroundColor: input.tokens.color.accent,
          opacity: 0.18,
        },
        children: [],
      },
    },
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
        backgroundColor: scene.background,
      },
      children,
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
