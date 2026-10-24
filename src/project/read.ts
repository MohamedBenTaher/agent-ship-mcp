import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { defaultTokens } from '../design/tokens.js';
import {
  type AssetSlot,
  type Finding,
  finding,
  type Permission,
  type Project,
  type StoreHints,
} from '../domain.js';

export { referencedIosUsageKeys } from './ios-usage.js';

const SKIP = new Set(['node_modules', 'build', '.dart_tool', 'Pods', '.gradle']);

export type DetectHit = {
  root: string;
  frameworks: Array<'react-native' | 'flutter'>;
};

export function projectKey(root: string): string {
  return createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 16);
}

export function discover(start: string): { hits: DetectHit[]; findings: Finding[] } {
  const root = path.resolve(start);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return {
      hits: [],
      findings: [
        finding({
          id: 'project.root.missing',
          severity: 'blocker',
          store: 'project',
          stage: 'detect',
          message: `No directory at ${root}.`,
          fix: 'Pass the app root that contains package.json or pubspec.yaml.',
        }),
      ],
    };
  }
  const own = frameworksAt(root);
  if (own.length > 0) {
    return { hits: [{ root, frameworks: own }], findings: [] };
  }
  const hits: DetectHit[] = [];
  for (const folder of ['apps', 'packages']) {
    walk(path.join(root, folder), 3, hits);
  }
  return { hits, findings: [] };
}

function walk(dir: string, depth: number, hits: DetectHit[]): void {
  if (depth < 0 || !isRealDirectory(dir)) {
    return;
  }
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  const frameworks = frameworksAt(dir);
  if (frameworks.length > 0) {
    hits.push({ root: dir, frameworks });
    return;
  }
  if (depth === 0) {
    return;
  }
  for (const entry of entries) {
    if (SKIP.has(entry)) {
      continue;
    }
    const next = path.join(dir, entry);
    if (isRealDirectory(next)) {
      walk(next, depth - 1, hits);
    }
  }
}

function frameworksAt(dir: string): Array<'react-native' | 'flutter'> {
  const found: Array<'react-native' | 'flutter'> = [];
  if (isReactNative(dir)) {
    found.push('react-native');
  }
  if (isFlutter(dir)) {
    found.push('flutter');
  }
  return found;
}

function isReactNative(dir: string): boolean {
  const pkgPath = path.join(dir, 'package.json');
  if (!existsSync(pkgPath)) {
    return false;
  }
  const pkg = readJson(pkgPath);
  const deps = {
    ...(asRecord(pkg.dependencies) ?? {}),
    ...(asRecord(pkg.devDependencies) ?? {}),
  };
  return 'react-native' in deps || 'expo' in deps;
}

function isFlutter(dir: string): boolean {
  const pubspec = path.join(dir, 'pubspec.yaml');
  if (!existsSync(pubspec)) {
    return false;
  }
  const text = readFileSync(pubspec, 'utf8');
  return /flutter:\s*\n(?:[ \t].*\n)*?[ \t]+sdk:\s*flutter\b/.test(text);
}

export function readProject(
  dir: string,
  framework: 'react-native' | 'flutter',
): {
  project: Project;
  findings: Finding[];
} {
  const findings: Finding[] = [];
  const sources: string[] = [];
  const hints = readHints(dir, sources);
  const locales = collectLocales(dir);
  if (locales.defaulted) {
    findings.push(
      finding({
        id: 'locale.defaulted',
        severity: 'warning',
        store: 'project',
        stage: 'detect',
        message: 'No locale files were found. The packet uses en-US.',
        fix: 'Add arb, InfoPlist.strings, or values-* locales, or set locales in agentship.project.json.',
      }),
    );
  }
  const permissions = readPermissions(dir);
  const platforms = platformsAt(dir);
  const description = readDescription(dir, framework, sources);

  if (framework === 'react-native') {
    return {
      project: readReactNative(
        dir,
        sources,
        hints,
        locales.tags,
        permissions,
        platforms,
        description,
        findings,
      ),
      findings,
    };
  }
  return {
    project: readFlutter(
      dir,
      sources,
      hints,
      locales.tags,
      permissions,
      platforms,
      description,
      findings,
    ),
    findings,
  };
}

function readReactNative(
  dir: string,
  sources: string[],
  hints: StoreHints,
  locales: string[],
  permissions: Permission[],
  platforms: Array<'ios' | 'android'>,
  description: string | undefined,
  findings: Finding[],
): Project {
  const appJsonPath = path.join(dir, 'app.json');
  const appConfigJson = path.join(dir, 'app.config.json');
  const dynamicTs = path.join(dir, 'app.config.ts');
  const dynamicJs = path.join(dir, 'app.config.js');
  const appJson = existsSync(appJsonPath)
    ? (asRecord(readJson(appJsonPath).expo) ?? readJson(appJsonPath))
    : {};
  if (existsSync(appJsonPath)) {
    sources.push('app.json');
  }
  const configJson = existsSync(appConfigJson) ? readJson(appConfigJson) : {};
  if (existsSync(appConfigJson)) {
    sources.push('app.config.json');
  }
  const expo = { ...asRecord(configJson.expo), ...appJson };
  const ios = asRecord(expo.ios) ?? {};
  const android = asRecord(expo.android) ?? {};
  const plist = readIosIdentity(dir);
  const gradle = readGradleIdentity(dir);
  if (plist) {
    sources.push(plist.source);
  }
  if (gradle) {
    sources.push(gradle.source);
  }
  const eas = readEas(dir, sources);

  const bundleFromJson = stringField(ios.bundleIdentifier);
  const packageFromJson = stringField(android.package);
  const dynamic = existsSync(dynamicTs) || existsSync(dynamicJs);
  if (
    dynamic &&
    !bundleFromJson &&
    !packageFromJson &&
    !plist?.bundleId &&
    !gradle?.applicationId
  ) {
    findings.push(
      finding({
        id: 'project.identity.dynamic_config',
        severity: 'blocker',
        store: 'project',
        stage: 'detect',
        message:
          'Identity lives in app.config.ts or app.config.js, which AgentShipMCP does not execute.',
        fix: 'Commit the resolved ids into app.json or agentship.project.json.',
      }),
    );
  }
  if (bundleFromJson && plist?.bundleId && bundleFromJson !== plist.bundleId) {
    findings.push(identityConflict('iOS bundle id', bundleFromJson, plist.bundleId));
  }
  if (packageFromJson && gradle?.applicationId && packageFromJson !== gradle.applicationId) {
    findings.push(
      identityConflict('Android application id', packageFromJson, gradle.applicationId),
    );
  }

  const supportsIpad = ipadSupport(dir, ios);
  const version = stringField(expo.version) ?? plist?.version ?? gradle?.versionName ?? '';
  const buildNumber =
    stringField(ios.buildNumber) ??
    (typeof android.versionCode === 'number' ? String(android.versionCode) : undefined) ??
    plist?.build ??
    gradle?.versionCode ??
    '';

  return {
    framework: 'react-native',
    root: dir,
    identity: {
      displayName: stringField(expo.name) ?? readPackageName(dir) ?? 'App',
      version,
      buildNumber,
      ios:
        platforms.includes('ios') || bundleFromJson || plist?.bundleId || eas.ascAppId
          ? {
              bundleId: bundleFromJson ?? plist?.bundleId ?? '',
              supportsIpad,
              ...(eas.ascAppId ? { ascAppId: eas.ascAppId } : {}),
            }
          : undefined,
      android:
        platforms.includes('android') || packageFromJson || gradle?.applicationId
          ? { applicationId: packageFromJson ?? gradle?.applicationId ?? '' }
          : undefined,
    },
    platforms,
    locales,
    permissions,
    design: defaultTokens(),
    storeHints: {
      ...hints,
      ...extraUrls(expo),
    },
    sources,
    description: stringField(expo.description) ?? description,
  };
}

function readFlutter(
  dir: string,
  sources: string[],
  hints: StoreHints,
  locales: string[],
  permissions: Permission[],
  platforms: Array<'ios' | 'android'>,
  description: string | undefined,
  _findings: Finding[],
): Project {
  const pubspec = readFileSync(path.join(dir, 'pubspec.yaml'), 'utf8');
  sources.push('pubspec.yaml');
  const name = pubspec.match(/^name:\s*(\S+)/m)?.[1] ?? 'App';
  const versionField = pubspec.match(/^version:\s*(\S+)/m)?.[1] ?? '';
  const [version, build] = versionField.split('+');
  const plist = readIosIdentity(dir);
  const gradle = readGradleIdentity(dir);
  if (plist) {
    sources.push(plist.source);
  }
  if (gradle) {
    sources.push(gradle.source);
  }
  return {
    framework: 'flutter',
    root: dir,
    identity: {
      displayName: name,
      version: version ?? '',
      buildNumber: build ?? gradle?.versionCode ?? plist?.build ?? '',
      ios:
        platforms.includes('ios') || plist?.bundleId
          ? { bundleId: plist?.bundleId ?? '', supportsIpad: ipadSupport(dir, {}) }
          : undefined,
      android:
        platforms.includes('android') || gradle?.applicationId
          ? { applicationId: gradle?.applicationId ?? '' }
          : undefined,
    },
    platforms,
    locales,
    permissions,
    design: defaultTokens(),
    storeHints: hints,
    sources,
    description,
  };
}

function extraUrls(expo: Record<string, unknown>): StoreHints {
  const extra = asRecord(expo.extra) ?? {};
  return {
    privacyPolicyUrl: stringField(extra.privacyPolicyUrl),
    supportUrl: stringField(extra.supportUrl),
    marketingUrl: stringField(extra.marketingUrl),
    copyright: stringField(extra.copyright),
  };
}

function readHints(dir: string, sources: string[]): StoreHints {
  const file = path.join(dir, 'agentship.project.json');
  if (!existsSync(file)) {
    return {};
  }
  sources.push('agentship.project.json');
  const json = readJson(file);
  const hints: StoreHints = {};
  const privacy = stringField(json.privacyPolicyUrl);
  const support = stringField(json.supportUrl);
  const marketing = stringField(json.marketingUrl);
  const copyright = stringField(json.copyright);
  const playIcon = stringField(json.playIcon);
  if (privacy) {
    hints.privacyPolicyUrl = privacy;
  }
  if (support) {
    hints.supportUrl = support;
  }
  if (marketing) {
    hints.marketingUrl = marketing;
  }
  if (copyright) {
    hints.copyright = copyright;
  }
  if (playIcon) {
    hints.playIcon = playIcon;
  }
  const captures = asRecord(json.captures);
  if (captures) {
    const provider =
      captures.provider === 'directory' || captures.provider === 'command'
        ? captures.provider
        : undefined;
    if (provider) {
      hints.captures = {
        provider,
        ...(stringField(captures.directory) ? { directory: stringField(captures.directory) } : {}),
        ...(stringField(captures.command) ? { command: stringField(captures.command) } : {}),
        ...(typeof captures.timeoutMs === 'number' ? { timeoutMs: captures.timeoutMs } : {}),
        ...(stringField(captures.device) ? { device: stringField(captures.device) } : {}),
      };
    }
  }
  const customAssets = json.customAssets;
  if (Array.isArray(customAssets)) {
    hints.customAssets = customAssets.flatMap((item) => {
      const record = asRecord(item);
      const slot = stringField(record?.slot);
      const locale = stringField(record?.locale);
      const assetPath = stringField(record?.path);
      if (!slot || !locale || !assetPath) {
        return [];
      }
      return [{ slot: slot as AssetSlot, locale, path: assetPath }];
    });
  }
  const metadataOverrides = asRecord(json.metadataOverrides);
  if (metadataOverrides) {
    const parsed: Record<string, Record<string, Record<string, string>>> = {};
    for (const [storeKey, byLocale] of Object.entries(metadataOverrides)) {
      const localeRecord = asRecord(byLocale);
      if (!localeRecord) {
        continue;
      }
      parsed[storeKey] = {};
      for (const [locale, fields] of Object.entries(localeRecord)) {
        const fieldRecord = asRecord(fields);
        if (!fieldRecord) {
          continue;
        }
        parsed[storeKey]![locale] = {};
        for (const [field, value] of Object.entries(fieldRecord)) {
          if (typeof value === 'string') {
            parsed[storeKey]![locale]![field] = value;
          }
        }
      }
    }
    hints.metadataOverrides = parsed;
  }
  return hints;
}

function readEas(dir: string, sources: string[]): { ascAppId?: string } {
  const file = path.join(dir, 'eas.json');
  if (!isRealFile(file)) {
    return {};
  }
  sources.push('eas.json');
  const ascAppId = readAscAppId(readJson(file));
  return ascAppId ? { ascAppId } : {};
}

function readAscAppId(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = readAscAppId(item);
      if (found) {
        return found;
      }
    }
    return undefined;
  }
  const record = asRecord(value);
  if (!record) {
    return undefined;
  }
  const direct = stringField(record.ascAppId);
  if (direct) {
    return direct;
  }
  for (const nested of Object.values(record)) {
    const found = readAscAppId(nested);
    if (found) {
      return found;
    }
  }
  return undefined;
}

export function easSecretsIgnored(dir: string): boolean {
  const file = path.join(dir, 'eas.json');
  if (!isRealFile(file)) {
    return true;
  }
  const kept = JSON.stringify({ ascAppId: readAscAppId(readJson(file)) });
  return !kept.includes('password') && !kept.includes('appleId');
}

function readDescription(
  dir: string,
  framework: 'react-native' | 'flutter',
  sources: string[],
): string | undefined {
  if (framework === 'flutter') {
    const pubspec = readFileSync(path.join(dir, 'pubspec.yaml'), 'utf8');
    const description = pubspec.match(/^description:\s*(.+)$/m)?.[1]?.replace(/^["']|["']$/g, '');
    if (description) {
      return description.trim();
    }
  }
  const readme = path.join(dir, 'README.md');
  if (!existsSync(readme)) {
    return undefined;
  }
  sources.push('README.md');
  const text = readFileSync(readme, 'utf8');
  const paragraph = text
    .split(/\n\s*\n/)
    .map((block) => block.replace(/^#+\s+/gm, '').trim())
    .find((block) => block.length > 0 && !block.startsWith('#'));
  return paragraph;
}

function collectLocales(dir: string): { tags: string[]; defaulted: boolean } {
  const tags = new Set<string>();
  const projectFile = path.join(dir, 'agentship.project.json');
  if (existsSync(projectFile)) {
    const json = readJson(projectFile);
    const listed = json.locales;
    if (Array.isArray(listed)) {
      for (const tag of listed) {
        if (typeof tag === 'string' && tag.length > 0) {
          tags.add(tag);
        }
      }
    }
  }
  collectArb(dir, tags);
  collectLproj(dir, tags);
  collectAndroidValues(dir, tags);
  collectExpoLocales(dir, tags);
  if (tags.size === 0) {
    return { tags: ['en-US'], defaulted: true };
  }
  return { tags: [...tags], defaulted: false };
}

function collectExpoLocales(dir: string, tags: Set<string>): void {
  for (const name of ['app.json', 'app.config.json']) {
    const file = path.join(dir, name);
    if (!isRealFile(file)) {
      continue;
    }
    const json = readJson(file);
    const expo = asRecord(json.expo) ?? json;
    const locales = asRecord(expo.locales);
    if (!locales) {
      continue;
    }
    for (const [tag, value] of Object.entries(locales)) {
      if (typeof value === 'string' && tag.trim().length > 0) {
        tags.add(tag);
      }
    }
  }
}

function collectArb(dir: string, tags: Set<string>): void {
  const l10n = path.join(dir, 'lib', 'l10n');
  if (!existsSync(l10n)) {
    return;
  }
  for (const file of readdirSync(l10n)) {
    const match = file.match(/^app_([a-z]{2}(?:_[A-Z]{2})?)\.arb$/);
    const raw = match?.[1];
    if (raw) {
      tags.add(raw.replace('_', '-'));
    }
  }
}

function collectLproj(dir: string, tags: Set<string>): void {
  const ios = path.join(dir, 'ios');
  if (!existsSync(ios)) {
    return;
  }
  walkFiles(ios, 4, (file) => {
    const match = file.match(/\.lproj$/);
    if (match) {
      const base = path.basename(file, '.lproj');
      if (base !== 'Base') {
        tags.add(base.replace('_', '-'));
      }
    }
  });
}

function collectAndroidValues(dir: string, tags: Set<string>): void {
  const res = path.join(dir, 'android', 'app', 'src', 'main', 'res');
  if (!existsSync(res)) {
    return;
  }
  for (const entry of readdirSync(res)) {
    const match = entry.match(/^values-([a-z]{2})(?:-r([A-Z]{2}))?$/);
    if (!match) {
      continue;
    }
    const language = match[1];
    const region = match[2];
    if (language && region) {
      tags.add(`${language}-${region}`);
    } else if (language) {
      tags.add(language);
    }
  }
}

function walkFiles(dir: string, depth: number, visit: (file: string) => void): void {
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
      visit(next);
      walkFiles(next, depth - 1, visit);
    }
  }
}

function readPermissions(dir: string): Permission[] {
  const permissions: Permission[] = [];
  const plist = findPlist(dir);
  if (plist) {
    const text = readFileSync(plist, 'utf8');
    const pairs = [
      ...text.matchAll(/<key>([^<]*UsageDescription)<\/key>\s*<string>([^<]*)<\/string>/g),
    ];
    for (const pair of pairs) {
      const key = pair[1];
      if (!key) {
        continue;
      }
      permissions.push({ platform: 'ios', key, reason: pair[2] ?? '' });
    }
  }
  const manifest = path.join(dir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  if (existsSync(manifest)) {
    const text = readFileSync(manifest, 'utf8');
    for (const match of text.matchAll(/uses-permission[^>]*android:name="([^"]+)"/g)) {
      const key = match[1];
      if (key) {
        permissions.push({ platform: 'android', key });
      }
    }
  }
  return permissions;
}

function platformsAt(dir: string): Array<'ios' | 'android'> {
  const platforms: Array<'ios' | 'android'> = [];
  if (existsSync(path.join(dir, 'ios'))) {
    platforms.push('ios');
  }
  if (existsSync(path.join(dir, 'android'))) {
    platforms.push('android');
  }
  return platforms;
}

function ipadSupport(dir: string, ios: Record<string, unknown>): boolean | 'unknown' {
  if (typeof ios.supportsTablet === 'boolean') {
    return ios.supportsTablet;
  }
  const pbx = findFile(path.join(dir, 'ios'), (name) => name.endsWith('.pbxproj'), 4);
  if (!pbx) {
    return 'unknown';
  }
  const text = readFileSync(pbx, 'utf8');
  const match = text.match(/TARGETED_DEVICE_FAMILY\s*=\s*"?([0-9,\s]+)"?/);
  const value = match?.[1];
  if (!value) {
    return 'unknown';
  }
  const ids = value.split(',').map((part) => part.trim());
  return ids.includes('2');
}

type NativeIds = {
  source: string;
  bundleId?: string;
  version?: string;
  build?: string;
  applicationId?: string;
  versionName?: string;
  versionCode?: string;
};

function readIosIdentity(dir: string): NativeIds | undefined {
  const plist = findPlist(dir);
  if (!plist) {
    return undefined;
  }
  const text = readFileSync(plist, 'utf8');
  return {
    source: path.relative(dir, plist),
    bundleId: plistString(text, 'CFBundleIdentifier'),
    version: plistString(text, 'CFBundleShortVersionString'),
    build: plistString(text, 'CFBundleVersion'),
  };
}

function readGradleIdentity(dir: string): NativeIds | undefined {
  const groovy = path.join(dir, 'android', 'app', 'build.gradle');
  const kotlin = path.join(dir, 'android', 'app', 'build.gradle.kts');
  const file = existsSync(groovy) ? groovy : existsSync(kotlin) ? kotlin : undefined;
  if (!file) {
    return undefined;
  }
  const text = readFileSync(file, 'utf8');
  const block = text.match(/defaultConfig\s*\{([\s\S]*?)\}/)?.[1] ?? text;
  return {
    source: path.relative(dir, file),
    applicationId: block.match(/applicationId\s*=?\s*['"]([^'"]+)['"]/)?.[1],
    versionName: block.match(/versionName\s*=?\s*['"]([^'"]+)['"]/)?.[1],
    versionCode: block.match(/versionCode\s*=?\s*(\d+)/)?.[1],
  };
}

function findPlist(dir: string): string | undefined {
  return findFile(path.join(dir, 'ios'), (name) => name === 'Info.plist', 5);
}

function findFile(dir: string, pred: (name: string) => boolean, depth: number): string | undefined {
  if (depth < 0 || !isRealDirectory(dir)) {
    return undefined;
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
    if (pred(entry) && stat.isFile()) {
      return next;
    }
    if (stat.isDirectory()) {
      const found = findFile(next, pred, depth - 1);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

function isRealDirectory(dir: string): boolean {
  const stat = safeLstat(dir);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
}

function isRealFile(file: string): boolean {
  const stat = safeLstat(file);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isFile());
}

function safeLstat(file: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(file);
  } catch {
    return undefined;
  }
}

function plistString(text: string, key: string): string | undefined {
  const match = text.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  return match?.[1];
}

function readPackageName(dir: string): string | undefined {
  const pkg = path.join(dir, 'package.json');
  if (!existsSync(pkg)) {
    return undefined;
  }
  const name = readJson(pkg).name;
  return typeof name === 'string' ? name : undefined;
}

function identityConflict(label: string, left: string, right: string): Finding {
  return finding({
    id: 'project.identity.conflict',
    severity: 'blocker',
    store: 'project',
    stage: 'detect',
    field: label,
    message: `${label} disagrees: ${left} and ${right}.`,
    fix: 'Make the manifest and the native project use the same id.',
  });
}

function readJson(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return asRecord(parsed) ?? {};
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

export function missingIdentity(project: Project, stores: Array<'apple' | 'google'>): Finding[] {
  const findings: Finding[] = [];
  if (stores.includes('apple')) {
    if (!project.platforms.includes('ios') || !project.identity.ios?.bundleId) {
      findings.push(
        finding({
          id: 'project.identity.ios',
          severity: 'blocker',
          store: 'apple',
          stage: 'detect',
          message: 'The iOS bundle id is missing.',
          fix: 'Set expo.ios.bundleIdentifier or CFBundleIdentifier.',
        }),
      );
    }
  }
  if (stores.includes('google')) {
    if (!project.platforms.includes('android') || !project.identity.android?.applicationId) {
      findings.push(
        finding({
          id: 'project.identity.android',
          severity: 'blocker',
          store: 'google',
          stage: 'detect',
          message: 'The Android application id is missing.',
          fix: 'Set expo.android.package or applicationId.',
        }),
      );
    }
  }
  return findings;
}
