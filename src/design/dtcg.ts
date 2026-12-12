import path from 'node:path';
import type { DesignTokens } from '../domain.js';

/** The agentship.tokens.json write shape (paths as written in the file). */
export type PartialTokensFile = {
  color?: Partial<DesignTokens['color']>;
  font?: {
    family?: string;
    files?: Array<{ weight: number; path: string }>;
  };
  spacing?: number;
  radius?: number;
  logo?: { path: string };
};

type Leaf = { value: unknown; type?: string };

const WEIGHT_NAMES: Record<number, string> = {
  100: 'thin',
  200: 'extralight',
  300: 'light',
  400: 'regular',
  500: 'medium',
  600: 'semibold',
  700: 'bold',
  800: 'extrabold',
  900: 'black',
};

const NAME_WEIGHTS: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  regular: 400,
  normal: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};

function relativeToRoot(root: string, file: string): string {
  if (!path.isAbsolute(file)) {
    return file;
  }
  const relative = path.relative(root, file);
  return relative.startsWith('..') ? path.basename(file) : relative;
}

function leaf(value: unknown, type: string, style: 'dtcg' | 'figma'): Record<string, unknown> {
  return style === 'dtcg' ? { $type: type, $value: value } : { type, value };
}

/** DesignTokens → W3C Design Tokens (DTCG) or Figma Tokens JSON. */
export function tokensToDesignTokens(
  tokens: DesignTokens,
  projectRoot: string,
  style: 'dtcg' | 'figma',
): Record<string, unknown> {
  const fontFiles: Record<string, unknown> = {};
  for (const file of tokens.font.files) {
    const name = WEIGHT_NAMES[file.weight] ?? `w${file.weight}`;
    fontFiles[name] = leaf(relativeToRoot(projectRoot, file.path), 'asset', style);
  }
  const font: Record<string, unknown> = {
    family: leaf(tokens.font.family, 'fontFamily', style),
  };
  if (Object.keys(fontFiles).length > 0) {
    font.file = fontFiles;
  }
  const out: Record<string, unknown> = {
    color: {
      background: leaf(tokens.color.background, 'color', style),
      surface: leaf(tokens.color.surface, 'color', style),
      text: leaf(tokens.color.text, 'color', style),
      primary: leaf(tokens.color.primary, 'color', style),
      secondary: leaf(tokens.color.secondary, 'color', style),
      accent: leaf(tokens.color.accent, 'color', style),
    },
    font,
    spacing: leaf(`${tokens.spacing}px`, style === 'figma' ? 'spacing' : 'dimension', style),
    radius: leaf(`${tokens.radius}px`, style === 'figma' ? 'borderRadius' : 'dimension', style),
  };
  if (tokens.logo) {
    out.asset = { logo: leaf(relativeToRoot(projectRoot, tokens.logo.path), 'asset', style) };
  }
  return out;
}

/** agentship.tokens.json write shape (the canonical local format). */
export function tokensToAgentshipFile(
  tokens: DesignTokens,
  projectRoot: string,
): PartialTokensFile {
  const out: PartialTokensFile = {
    color: { ...tokens.color },
    font: {
      family: tokens.font.family,
      files: tokens.font.files.map((file) => ({
        weight: file.weight,
        path: relativeToRoot(projectRoot, file.path),
      })),
    },
    spacing: tokens.spacing,
    radius: tokens.radius,
  };
  if (tokens.logo) {
    out.logo = { path: relativeToRoot(projectRoot, tokens.logo.path) };
  }
  return out;
}

type FlatLeaf = { path: string[]; value: unknown; type?: string };

function flatten(input: unknown, prefix: string[] = [], out: FlatLeaf[] = []): FlatLeaf[] {
  if (Array.isArray(input) || input === null || typeof input !== 'object') {
    if (prefix.length > 0) {
      out.push({ path: prefix, value: input });
    }
    return out;
  }
  const record = input as Record<string, unknown>;
  const isRgbObject =
    typeof record.r === 'number' && typeof record.g === 'number' && typeof record.b === 'number';
  if (isRgbObject && prefix.length > 0) {
    out.push({ path: prefix, value: record });
    return out;
  }
  const dtcgValue = record.$value;
  const figmaValue = record.value;
  if (dtcgValue !== undefined || figmaValue !== undefined) {
    const type = record.$type ?? record.type;
    out.push({
      path: prefix,
      value: dtcgValue !== undefined ? dtcgValue : figmaValue,
      ...(typeof type === 'string' ? { type } : {}),
    });
    return out;
  }
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith('$')) {
      continue;
    }
    flatten(value, [...prefix, key.toLowerCase()], out);
  }
  return out;
}

export function colorToHex(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const match = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(value.trim());
    const digits = match?.[1];
    if (!digits) {
      return undefined;
    }
    return digits.length === 8 ? `#${digits.slice(2)}` : `#${digits}`;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const channel = (key: string): number => {
      const raw = record[key];
      const num = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(num)) {
        return 0;
      }
      return Math.round(num <= 1 ? num * 255 : num);
    };
    if ('r' in record && 'g' in record && 'b' in record) {
      return `#${[channel('r'), channel('g'), channel('b')]
        .map((part) => part.toString(16).padStart(2, '0'))
        .join('')}`;
    }
  }
  return undefined;
}

function numberFrom(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function weightFromName(name: string): number | undefined {
  const lower = name.toLowerCase();
  const numeric = /(\d{3})/.exec(lower)?.[1];
  if (numeric) {
    const weight = Number(numeric);
    if (weight >= 100 && weight <= 900) {
      return weight;
    }
  }
  for (const [word, weight] of Object.entries(NAME_WEIGHTS)) {
    if (lower.includes(word)) {
      return weight;
    }
  }
  return undefined;
}

const COLOR_KEYS = new Set(['background', 'surface', 'text', 'primary', 'secondary', 'accent']);

/**
 * DTCG / Figma Tokens JSON → agentship.tokens.json shape. Unrecognized leaves
 * are reported as warnings instead of failing the whole import.
 */
export function dtcgToPartialTokens(input: unknown): {
  tokens: PartialTokensFile;
  warnings: string[];
} {
  const warnings: string[] = [];
  const tokens: PartialTokensFile = {};
  const fontFiles = new Map<number, string>();

  for (const leafEntry of flatten(input)) {
    const pathKey = leafEntry.path.join('.');
    const last = leafEntry.path.at(-1) ?? '';
    const inColor = leafEntry.path.includes('color');

    if (inColor && COLOR_KEYS.has(last)) {
      const hex = colorToHex(leafEntry.value);
      if (hex) {
        tokens.color = { ...(tokens.color ?? {}), [last]: hex };
      } else {
        warnings.push(`color.${last}: value is not a hex color, skipped`);
      }
      continue;
    }
    if (
      last === 'family' &&
      leafEntry.path.includes('font') &&
      typeof leafEntry.value === 'string'
    ) {
      tokens.font = { ...(tokens.font ?? {}), family: leafEntry.value };
      continue;
    }
    if (
      leafEntry.path.includes('font') &&
      (leafEntry.path.includes('file') || leafEntry.path.includes('files')) &&
      typeof leafEntry.value === 'string'
    ) {
      const weight = weightFromName(last) ?? 400;
      if (!fontFiles.has(weight)) {
        fontFiles.set(weight, leafEntry.value);
      }
      continue;
    }
    if (leafEntry.path.includes('spacing')) {
      const num = numberFrom(leafEntry.value);
      if (num !== undefined && tokens.spacing === undefined) tokens.spacing = num;
      continue;
    }
    if (leafEntry.path.includes('radius')) {
      const num = numberFrom(leafEntry.value);
      if (num !== undefined && tokens.radius === undefined) tokens.radius = num;
      continue;
    }
    if ((last === 'logo' || last === 'icon') && typeof leafEntry.value === 'string') {
      tokens.logo = { path: leafEntry.value };
      continue;
    }
    warnings.push(`${pathKey}: not mapped to an AgentShip token, skipped`);
  }

  if (fontFiles.size > 0) {
    tokens.font = {
      ...(tokens.font ?? {}),
      files: [...fontFiles.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([weight, filePath]) => ({ weight, path: filePath })),
    };
  }
  return { tokens, warnings };
}
