/**
 * HEURISTIC. Google describes cutoff zones and does not publish pixel insets.
 * Caption and logo stay inside the center 80% of the feature graphic.
 * That inset is not a store measurement.
 */
export const FEATURE_GRAPHIC_CENTER_RATIO = 0.8;

export type LayoutBox = {
  width: number;
  height: number;
  paddingX: number;
  paddingY: number;
};

export function screenshotBox(width: number, height: number): LayoutBox {
  return {
    width,
    height,
    paddingX: Math.round(width * 0.06),
    paddingY: Math.round(height * 0.05),
  };
}

export function featureGraphicBox(width: number, height: number): LayoutBox {
  const inset = (1 - FEATURE_GRAPHIC_CENTER_RATIO) / 2;
  return {
    width,
    height,
    paddingX: Math.round(width * inset),
    paddingY: Math.round(height * inset),
  };
}

export function containedSize(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number,
  maxHeight: number,
  maxScale: number,
): { width: number; height: number; scale: number; capped: boolean } {
  const fit = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight);
  const scale = Math.min(fit, maxScale);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
    scale,
    capped: fit > maxScale,
  };
}
