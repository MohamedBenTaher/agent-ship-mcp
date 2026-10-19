import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import sharp from 'sharp';
import { type DesignTokens, type Finding, finding, type Project, sha256 } from '../domain.js';

const require = createRequire(import.meta.url);

export const BUNDLED_FONT_FAMILY = 'Inter';

export function bundledFontPath(): string {
  return require.resolve('@fontsource/inter/files/inter-latin-400-normal.woff');
}

export function defaultTokens(): DesignTokens {
  const fontPath = bundledFontPath();
  return {
    source: 'inferred',
    color: {
      background: '#0F1115',
      surface: '#1A1D24',
      text: '#F4F1EA',
      primary: '#E8FF47',
      secondary: '#8AB4FF',
      accent: '#FF7A59',
    },
    font: {
      family: BUNDLED_FONT_FAMILY,
      files: [{ weight: 400, path: fontPath, sha256: sha256(readFileSync(fontPath)) }],
      bundledFallback: true,
    },
    spacing: 8,
    radius: 16,
  };
}

type PartialTokens = {
  color?: Partial<DesignTokens['color']>;
  font?: { family?: string; files?: Array<{ weight: number; path: string }> };
  logo?: { path: string };
  spacing?: number;
  radius?: number;
  backgroundOverride?: { path: string };
};

export async function extractDesign(
  project: Project,
  backgroundPath?: string,
): Promise<{ tokens: DesignTokens; filesRead: string[]; findings: Finding[] }> {
  const filesRead: string[] = [];
  const base = defaultTokens();
  const extracted = extractStatic(project.root, filesRead);
  const override = readOverrideFile(project.root, filesRead);
  const colors = {
    ...base.color,
    ...extracted.color,
    ...override.color,
  };
  let source: DesignTokens['source'] = 'inferred';
  if (Object.keys(extracted.color ?? {}).length > 0) {
    source = 'extracted';
  }
  if (override.color && Object.keys(override.color).length > 0) {
    source = 'override';
  }

  const logoPath = firstExisting(project.root, [
    override.logo?.path,
    extracted.logo?.path,
    'assets/icon.png',
    'assets/images/icon.png',
  ]);
  if (!hasAnyColor(extracted.color) && !hasAnyColor(override.color) && logoPath) {
    const dominant = await dominantColor(logoPath);
    colors.primary = dominant;
    colors.accent = dominant;
    source = 'inferred';
  }

  const fontFile = resolveFont(project.root, override.font?.files?.[0]?.path);
  const font = fontFile
    ? {
        family: override.font?.family ?? extracted.font?.family ?? BUNDLED_FONT_FAMILY,
        files: [{ weight: 400, path: fontFile, sha256: sha256(readFileSync(fontFile)) }],
        bundledFallback: false,
      }
    : base.font;

  const background = backgroundPath ?? override.backgroundOverride?.path;
  const resolvedBackground = background ? resolveExisting(project.root, background) : undefined;

  const tokens: DesignTokens = {
    source: font.bundledFallback && source !== 'override' ? 'inferred' : source,
    color: colors,
    font,
    spacing: override.spacing ?? extracted.spacing ?? base.spacing,
    radius: override.radius ?? extracted.radius ?? base.radius,
  };
  if (logoPath) {
    tokens.logo = { path: logoPath, sha256: sha256(readFileSync(logoPath)) };
  }
  if (resolvedBackground) {
    tokens.backgroundOverride = {
      path: resolvedBackground,
      sha256: sha256(readFileSync(resolvedBackground)),
    };
  }

  const findings: Finding[] = [];
  if (tokens.source === 'inferred' || tokens.font.bundledFallback) {
    findings.push(
      finding({
        id: 'design.tokens.inferred',
        severity: 'warning',
        store: 'project',
        stage: 'design',
        message: tokens.font.bundledFallback
          ? 'Colors or the font fell through to inference. The bundled Inter face is the renderer font.'
          : 'Colors were inferred from the icon or the default palette.',
        fix: 'Add agentship.tokens.json with color and a font file path.',
      }),
    );
  }
  return { tokens, filesRead, findings };
}

function extractStatic(root: string, filesRead: string[]): PartialTokens {
  const tokens: PartialTokens = { color: {} };
  const xml = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'colors.xml');
  if (existsSync(xml)) {
    filesRead.push(path.relative(root, xml));
    const text = readFileSync(xml, 'utf8');
    for (const match of text.matchAll(
      /<color name="([^"]+)">\s*(#[0-9A-Fa-f]{6,8})\s*<\/color>/g,
    )) {
      const name = match[1];
      const hex = match[2];
      if (name && hex) {
        assignColor(tokens, name, hex.slice(0, 7));
      }
    }
  }
  const tailwind = ['tailwind.config.js', 'tailwind.config.ts'].map((file) =>
    path.join(root, file),
  );
  for (const file of tailwind) {
    if (!existsSync(file)) {
      continue;
    }
    filesRead.push(path.relative(root, file));
    const text = readFileSync(file, 'utf8');
    if (text.includes('=>') || text.includes('function')) {
      continue;
    }
    for (const match of text.matchAll(
      /(background|surface|text|primary|secondary|accent)\s*:\s*['"](#[0-9A-Fa-f]{6})['"]/g,
    )) {
      const name = match[1];
      const hex = match[2];
      if (name && hex) {
        assignColor(tokens, name, hex);
      }
    }
  }
  const themeFiles = findDartThemes(root);
  for (const file of themeFiles) {
    filesRead.push(path.relative(root, file));
    const text = readFileSync(file, 'utf8');
    if (text.includes('ThemeData(') && text.includes('=>')) {
      continue;
    }
    for (const match of text.matchAll(
      /(primary|secondary|surface|background|onSurface)\s*:\s*Color\(\s*0x([0-9A-Fa-f]{8})\s*\)/g,
    )) {
      const name = match[1];
      const hex = match[2];
      if (name && hex) {
        assignColor(
          tokens,
          name === 'background' ? 'background' : name === 'onSurface' ? 'text' : name,
          `#${hex.slice(2)}`,
        );
      }
    }
  }
  return tokens;
}

function findDartThemes(root: string): string[] {
  const lib = path.join(root, 'lib');
  if (!existsSync(lib)) {
    return [];
  }
  const found: string[] = [];
  walk(lib, 0, found);
  return found.slice(0, 200);
}

function walk(dir: string, depth: number, found: string[]): void {
  if (depth > 6 || found.length >= 200) {
    return;
  }
  for (const entry of readdirSync(dir)) {
    const next = path.join(dir, entry);
    const stat = statSync(next);
    if (stat.isDirectory()) {
      walk(next, depth + 1, found);
    } else if (entry.endsWith('.dart') && /theme|color/i.test(entry)) {
      found.push(next);
    }
  }
}

function readOverrideFile(root: string, filesRead: string[]): PartialTokens {
  const file = path.join(root, 'agentship.tokens.json');
  if (!existsSync(file)) {
    return {};
  }
  filesRead.push('agentship.tokens.json');
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as PartialTokens;
  return parsed;
}

function assignColor(tokens: PartialTokens, name: string, hex: string): void {
  const color = tokens.color ?? {};
  tokens.color = color;
  const key = name.toLowerCase();
  if (key === 'background' || key === 'colorbackground') {
    color.background = hex;
  } else if (key === 'surface') {
    color.surface = hex;
  } else if (key === 'text' || key === 'onbackground' || key === 'onsurface') {
    color.text = hex;
  } else if (key === 'primary' || key === 'colorprimary') {
    color.primary = hex;
  } else if (key === 'secondary' || key === 'colorsecondary') {
    color.secondary = hex;
  } else if (key === 'accent' || key === 'coloraccent') {
    color.accent = hex;
  }
}

function hasAnyColor(color: Partial<DesignTokens['color']> | undefined): boolean {
  return Boolean(color && Object.values(color).some((value) => value));
}

async function dominantColor(file: string): Promise<string> {
  const stats = await sharp(file).stats();
  const channel = (index: number) => Math.round(stats.channels[index]?.mean ?? 0);
  return `#${[channel(0), channel(1), channel(2)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

function resolveFont(root: string, requested: string | undefined): string | undefined {
  if (!requested) {
    return undefined;
  }
  const resolved = resolveExisting(root, requested);
  return resolved;
}

function resolveExisting(root: string, requested: string): string | undefined {
  const absolute = path.isAbsolute(requested) ? requested : path.join(root, requested);
  return existsSync(absolute) ? absolute : undefined;
}

function firstExisting(root: string, candidates: Array<string | undefined>): string | undefined {
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    const resolved = resolveExisting(root, candidate);
    if (resolved) {
      return resolved;
    }
  }
  return undefined;
}
