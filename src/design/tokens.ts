import { lstatSync, readdirSync, readFileSync, type Stats } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import sharp from 'sharp';
import { parse as parseYaml } from 'yaml';
import { type DesignTokens, type Finding, finding, type Project, sha256 } from '../domain.js';

const require = createRequire(import.meta.url);

export const BUNDLED_FONT_FAMILY = 'Inter';

const SKIP = new Set(['node_modules', 'build', '.dart_tool', 'Pods', '.gradle']);

const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.woff', '.woff2']);
const FONT_DIRECTORIES = [
  'assets/fonts',
  'assets/font',
  'fonts',
  'src/assets/fonts',
  'resources/fonts',
];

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

type FontSpec = { weight?: number; path: string };

type PartialTokens = {
  color?: Partial<DesignTokens['color']>;
  font?: { family?: string; path?: string; files?: FontSpec[] };
  logo?: { path: string };
  spacing?: number;
  radius?: number;
  backgroundOverride?: { path: string };
};

type StaticDesign = PartialTokens & { logoCandidates: string[] };

export async function extractDesign(
  project: Project,
  backgroundPath?: string,
): Promise<{ tokens: DesignTokens; filesRead: string[]; findings: Finding[] }> {
  const filesRead: string[] = [];
  const base = defaultTokens();
  const native = extractNative(project.root, filesRead);
  const framework = extractFramework(project.root, filesRead);
  const override = readOverrideFile(project.root, filesRead);
  const colors = {
    ...base.color,
    ...native.color,
    ...framework.color,
    ...override.color,
  };
  let source: DesignTokens['source'] = 'inferred';
  if (hasAnyColor(native.color) || hasAnyColor(framework.color)) {
    source = 'extracted';
  }
  if (hasAnyColor(override.color)) {
    source = 'override';
  }

  const logoPath = firstExisting(project.root, [
    override.logo?.path,
    ...native.logoCandidates,
    ...framework.logoCandidates,
    'assets/icon.png',
    'assets/images/icon.png',
  ]);
  if (
    !hasAnyColor(native.color) &&
    !hasAnyColor(framework.color) &&
    !hasAnyColor(override.color) &&
    logoPath
  ) {
    const dominant = await dominantColor(logoPath);
    colors.primary = dominant;
    colors.accent = dominant;
    source = 'inferred';
  }

  const overrideFiles = resolveFontSpecs(project.root, [
    ...(override.font?.files ?? []),
    ...(override.font?.path ? [{ path: override.font.path }] : []),
  ]);
  const discoveredFiles = resolveFontSpecs(project.root, [
    ...(framework.font?.files ?? []),
    ...(native.font?.files ?? []),
  ]);
  const fontFiles = overrideFiles.length > 0 ? overrideFiles : discoveredFiles;
  const requestedFamily =
    override.font?.family ??
    framework.font?.family ??
    native.font?.family ??
    (fontFiles[0] ? inferFontFamily(fontFiles[0].path) : undefined);
  for (const file of fontFiles) {
    filesRead.push(path.relative(project.root, file.path));
  }
  const font: DesignTokens['font'] =
    fontFiles.length > 0
      ? {
          family: requestedFamily ?? BUNDLED_FONT_FAMILY,
          files: fontFiles.map((file) => ({ ...file, sha256: sha256(readFileSync(file.path)) })),
          bundledFallback: false,
        }
      : {
          ...base.font,
          substitution:
            requestedFamily && requestedFamily !== BUNDLED_FONT_FAMILY
              ? requestedFamily
              : BUNDLED_FONT_FAMILY,
        };

  const background = backgroundPath ?? override.backgroundOverride?.path;
  const resolvedBackground = background ? resolveExisting(project.root, background) : undefined;

  const tokens: DesignTokens = {
    source,
    color: colors,
    font,
    spacing: override.spacing ?? framework.spacing ?? native.spacing ?? base.spacing,
    radius: override.radius ?? framework.radius ?? native.radius ?? base.radius,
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

function extractNative(root: string, filesRead: string[]): StaticDesign {
  const tokens: StaticDesign = { color: {}, logoCandidates: [] };
  readColorsXml(root, tokens, filesRead);
  readAssetCatalogColors(root, tokens, filesRead);
  readExpoStatic(root, tokens, filesRead);
  readFlutterLauncher(root, tokens, filesRead);
  readProjectFontDirectories(root, tokens, filesRead);
  const appIcon = findAppIcon(root);
  if (appIcon) {
    tokens.logoCandidates.push(appIcon);
  }
  const mipmap = findMipmap(root);
  if (mipmap) {
    tokens.logoCandidates.push(mipmap);
  }
  return tokens;
}

function extractFramework(root: string, filesRead: string[]): StaticDesign {
  const tokens: StaticDesign = { color: {}, logoCandidates: [] };
  readTailwind(root, tokens, filesRead);
  readDartThemes(root, tokens, filesRead);
  readFlutterFonts(root, tokens, filesRead);
  readExpoGoogleFonts(root, tokens, filesRead);
  return tokens;
}

function readColorsXml(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const xml = path.join(root, 'android', 'app', 'src', 'main', 'res', 'values', 'colors.xml');
  if (!isRealFile(xml)) {
    return;
  }
  filesRead.push(path.relative(root, xml));
  const text = readFileSync(xml, 'utf8');
  for (const match of text.matchAll(/<color name="([^"]+)">\s*(#[0-9A-Fa-f]{6,8})\s*<\/color>/g)) {
    const name = match[1];
    const hex = match[2] ? normalizeHex(match[2]) : undefined;
    if (name && hex) {
      assignColor(tokens, name, hex);
    }
  }
}

function readAssetCatalogColors(root: string, tokens: StaticDesign, filesRead: string[]): void {
  walkReal(path.join(root, 'ios'), 6, (file) => {
    if (!file.endsWith(`${path.sep}Contents.json`) || !file.includes('.colorset')) {
      return;
    }
    filesRead.push(path.relative(root, file));
    const name = path.basename(path.dirname(file), '.colorset');
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const record = asRecord(parsed);
    const entries = record?.colors;
    if (!Array.isArray(entries)) {
      return;
    }
    for (const entry of entries) {
      const color = asRecord(asRecord(entry)?.color);
      const components = asRecord(color?.components);
      const hex = components ? componentsToHex(components) : undefined;
      if (hex) {
        assignColor(tokens, name, hex);
      }
    }
  });
}

function readExpoStatic(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const expo = readExpoManifest(root, filesRead);
  if (!expo) {
    return;
  }
  const icon = stringField(expo.icon);
  if (icon) {
    tokens.logoCandidates.push(icon);
  }
  const splash = asRecord(expo.splash);
  const splashColor = stringField(splash?.backgroundColor);
  const splashHex = splashColor ? normalizeHex(splashColor) : undefined;
  if (splashHex) {
    assignColor(tokens, 'background', splashHex);
  }
  const android = asRecord(expo.android);
  const adaptive = asRecord(android?.adaptiveIcon);
  const adaptiveColor = stringField(adaptive?.backgroundColor);
  const adaptiveHex = adaptiveColor ? normalizeHex(adaptiveColor) : undefined;
  if (adaptiveHex && !tokens.color?.background) {
    assignColor(tokens, 'background', adaptiveHex);
  }
  const foreground = stringField(adaptive?.foregroundImage);
  if (foreground) {
    tokens.logoCandidates.push(foreground);
  }
}

function readExpoManifest(root: string, filesRead: string[]): Record<string, unknown> | undefined {
  for (const name of ['app.json', 'app.config.json']) {
    const file = path.join(root, name);
    if (!isRealFile(file)) {
      continue;
    }
    filesRead.push(name);
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const record = asRecord(parsed);
    if (!record) {
      continue;
    }
    return asRecord(record.expo) ?? record;
  }
  return undefined;
}

function readFlutterLauncher(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const file = path.join(root, 'pubspec.yaml');
  if (!isRealFile(file)) {
    return;
  }
  const parsed: unknown = parseYaml(readFileSync(file, 'utf8'));
  const record = asRecord(parsed);
  const icons = asRecord(record?.flutter_launcher_icons) ?? asRecord(record?.flutter_icons);
  if (!icons) {
    return;
  }
  filesRead.push('pubspec.yaml');
  const image = stringField(icons.image_path);
  const foreground = stringField(icons.adaptive_icon_foreground);
  if (image) {
    tokens.logoCandidates.push(image);
  }
  if (foreground) {
    tokens.logoCandidates.push(foreground);
  }
  const background = stringField(icons.adaptive_icon_background);
  const hex = background ? normalizeHex(background) : undefined;
  if (hex) {
    assignColor(tokens, 'background', hex);
  }
}

function readTailwind(root: string, tokens: StaticDesign, filesRead: string[]): void {
  for (const name of ['tailwind.config.js', 'tailwind.config.ts']) {
    const file = path.join(root, name);
    if (!isRealFile(file)) {
      continue;
    }
    filesRead.push(name);
    const text = readFileSync(file, 'utf8');
    if (text.includes('=>') || text.includes('function')) {
      continue;
    }
    for (const match of text.matchAll(
      /(background|surface|text|primary|secondary|accent)\s*:\s*['"](#[0-9A-Fa-f]{6})['"]/g,
    )) {
      const colorName = match[1];
      const hex = match[2];
      if (colorName && hex) {
        assignColor(tokens, colorName, hex);
      }
    }
  }
}

function readDartThemes(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const found: string[] = [];
  walkReal(path.join(root, 'lib'), 6, (file) => {
    const base = path.basename(file);
    if (base.endsWith('.dart') && /theme|color/i.test(base)) {
      found.push(file);
    }
  });
  for (const file of found.slice(0, 200)) {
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
}

function readProjectFontDirectories(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const found: string[] = [];
  for (const dir of FONT_DIRECTORIES) {
    walkReal(path.join(root, dir), 3, (file) => {
      if (isFontPath(file)) {
        found.push(file);
      }
    });
  }
  if (found.length === 0) {
    return;
  }
  filesRead.push(...found.map((file) => path.relative(root, file)));
  tokens.font = {
    family: inferFontFamily(found[0] ?? ''),
    files: found.map((file) => ({ path: file })),
  };
}

function readFlutterFonts(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const file = path.join(root, 'pubspec.yaml');
  if (!isRealFile(file)) {
    return;
  }
  const parsed: unknown = parseYaml(readFileSync(file, 'utf8'));
  const flutter = asRecord(asRecord(parsed)?.flutter);
  const families = flutter?.fonts;
  if (!Array.isArray(families)) {
    return;
  }
  for (const entry of families) {
    const family = asRecord(entry);
    const name = stringField(family?.family);
    const entries = family?.fonts;
    if (!name || !Array.isArray(entries)) {
      continue;
    }
    const files: FontSpec[] = [];
    for (const item of entries) {
      const record = asRecord(item);
      const asset = stringField(record?.asset);
      if (!asset || !isFontPath(asset)) {
        continue;
      }
      const weight = typeof record?.weight === 'number' ? record.weight : undefined;
      files.push({ path: asset, ...(weight ? { weight } : {}) });
    }
    if (files.length > 0) {
      filesRead.push('pubspec.yaml');
      tokens.font = { family: name, files };
    }
  }
}

function readExpoGoogleFonts(root: string, tokens: StaticDesign, filesRead: string[]): void {
  const file = path.join(root, 'package.json');
  if (!isRealFile(file)) {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return;
  }
  const record = asRecord(parsed);
  const dependencies = {
    ...(asRecord(record?.dependencies) ?? {}),
    ...(asRecord(record?.devDependencies) ?? {}),
  };
  for (const name of Object.keys(dependencies)) {
    const match = /^@expo-google-fonts\/(.+)$/.exec(name);
    const slug = match?.[1];
    if (!slug) {
      continue;
    }
    const files = expoGoogleFontFiles(path.join(root, 'node_modules', ...name.split('/')));
    if (files.length === 0) {
      continue;
    }
    filesRead.push(`${name} font files`);
    tokens.font = {
      family: familyFromSlug(slug),
      files: files.map((fontFile) => ({ path: fontFile })),
    };
    return;
  }
}

function expoGoogleFontFiles(packageRoot: string): string[] {
  if (!isRealDirectory(packageRoot)) {
    return [];
  }
  const found: string[] = [];
  for (const entry of readdirSync(packageRoot)) {
    const dir = path.join(packageRoot, entry);
    if (!isRealDirectory(dir) || /italic/i.test(entry)) {
      continue;
    }
    for (const file of safeReaddir(dir)) {
      if (isFontPath(file)) {
        found.push(path.join(dir, file));
      }
    }
  }
  return found.sort();
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function familyFromSlug(slug: string): string {
  return slug
    .split('-')
    .map((word) => (word.length > 0 ? word[0]!.toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function findAppIcon(root: string): string | undefined {
  const found: string[] = [];
  walkReal(path.join(root, 'ios'), 6, (file) => {
    if (
      file.includes(`${path.sep}AppIcon.appiconset${path.sep}`) &&
      file.toLowerCase().endsWith('.png')
    ) {
      found.push(file);
    }
  });
  found.sort((left, right) => iconScore(right) - iconScore(left));
  const best = found[0];
  return best ? path.relative(root, best) : undefined;
}

function findMipmap(root: string): string | undefined {
  const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
  const order = ['xxxhdpi', 'xxhdpi', 'xhdpi', 'hdpi', 'mdpi'];
  for (const density of order) {
    const candidate = path.join(res, `mipmap-${density}`, 'ic_launcher.png');
    if (isRealFile(candidate)) {
      return path.relative(root, candidate);
    }
  }
  return undefined;
}

function iconScore(file: string): number {
  const name = path.basename(file);
  if (name.includes('1024')) {
    return 10;
  }
  const scale = name.match(/@(\d)x/);
  return scale?.[1] ? Number(scale[1]) : 1;
}

function readOverrideFile(root: string, filesRead: string[]): PartialTokens {
  const file = path.join(root, 'agentship.tokens.json');
  if (!isRealFile(file)) {
    return {};
  }
  filesRead.push('agentship.tokens.json');
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return asRecord(parsed) ? (parsed as PartialTokens) : {};
}

function assignColor(tokens: PartialTokens, name: string, hex: string): void {
  const color = tokens.color ?? {};
  tokens.color = color;
  const key = name.toLowerCase().replace(/[^a-z]/g, '');
  if (key.includes('onsurface') || key.includes('onbackground') || key === 'text') {
    color.text = hex;
  } else if (key.includes('background')) {
    color.background = hex;
  } else if (key.includes('surface')) {
    color.surface = hex;
  } else if (key.includes('secondary')) {
    color.secondary = hex;
  } else if (key.includes('primary')) {
    color.primary = hex;
  } else if (key.includes('accent')) {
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

function normalizeHex(hex: string): string | undefined {
  const match = /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.exec(hex.trim());
  const digits = match?.[1];
  if (!digits) {
    return undefined;
  }
  if (digits.length === 8) {
    return `#${digits.slice(2)}`;
  }
  return `#${digits}`;
}

function componentsToHex(components: Record<string, unknown>): string | undefined {
  const red = componentByte(components.red);
  const green = componentByte(components.green);
  const blue = componentByte(components.blue);
  if (red === undefined || green === undefined || blue === undefined) {
    return undefined;
  }
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function componentByte(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return undefined;
  }
  const text = String(value).trim();
  if (/^0x[0-9a-f]+$/i.test(text)) {
    return Number.parseInt(text.slice(2), 16);
  }
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  if (parsed <= 1) {
    return Math.round(parsed * 255);
  }
  return Math.round(parsed);
}

function resolveFontSpecs(
  root: string,
  specs: FontSpec[],
): Array<{ weight: number; path: string }> {
  const seen = new Set<number>();
  const files: Array<{ weight: number; path: string }> = [];
  for (const spec of specs) {
    if (!spec.path || !isFontPath(spec.path)) {
      continue;
    }
    const resolved = resolveExisting(root, spec.path);
    if (!resolved) {
      continue;
    }
    const weight = spec.weight ?? inferFontWeight(resolved);
    if (seen.has(weight)) {
      continue;
    }
    seen.add(weight);
    files.push({ weight, path: resolved });
  }
  return files.sort((left, right) => left.weight - right.weight);
}

function isFontPath(file: string): boolean {
  return FONT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

function inferFontWeight(file: string): number {
  const base = path.basename(file);
  const explicit = /(\d{3})/.exec(base);
  const weight = explicit?.[1] ? Number(explicit[1]) : 0;
  if (weight >= 100 && weight <= 900) {
    return weight;
  }
  const lower = base.toLowerCase();
  if (lower.includes('semibold') || lower.includes('demibold')) {
    return 600;
  }
  if (lower.includes('medium')) {
    return 500;
  }
  if (lower.includes('extrabold') || lower.includes('black') || lower.includes('bold')) {
    return 700;
  }
  return 400;
}

function inferFontFamily(file: string): string {
  const base = path.basename(file).replace(/\.(ttf|otf|woff2?)$/i, '');
  const cleaned = base
    .replace(/[_-]?\d{3}[a-z]*.*$/i, '')
    .replace(
      /[_-]?(thin|extralight|light|regular|medium|semibold|demibold|bold|extrabold|black|italic)$/i,
      '',
    );
  const spaced = cleaned
    .replace(/[_-]+/g, ' ')
    .replace(/(?<=[a-z0-9])(?=[A-Z])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return spaced.length > 0 ? spaced : BUNDLED_FONT_FAMILY;
}

function resolveExisting(root: string, requested: string): string | undefined {
  const absolute = path.isAbsolute(requested) ? requested : path.join(root, requested);
  return isRealFile(absolute) ? absolute : undefined;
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

function walkReal(dir: string, depth: number, visit: (file: string) => void): void {
  if (depth < 0 || !isRealDirectory(dir)) {
    return;
  }
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) {
      continue;
    }
    const next = path.join(dir, entry);
    const stat = safeLstat(next);
    if (!stat || stat.isSymbolicLink()) {
      continue;
    }
    if (stat.isDirectory()) {
      walkReal(next, depth - 1, visit);
      continue;
    }
    if (stat.isFile()) {
      visit(next);
    }
  }
}

function isRealFile(file: string): boolean {
  const stat = safeLstat(file);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isFile());
}

function isRealDirectory(dir: string): boolean {
  const stat = safeLstat(dir);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
}

function safeLstat(file: string): Stats | undefined {
  try {
    return lstatSync(file);
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
