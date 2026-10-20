import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type LocaleText = { text: string; source: string };

/** Listing copy that already lives in the project for one locale. Not a translation of another locale. */
export function readLocaleText(root: string, locale: string): LocaleText | undefined {
  return readExpoLocale(root, locale) ?? readArb(root, locale) ?? readAndroidStrings(root, locale);
}

function readExpoLocale(root: string, locale: string): LocaleText | undefined {
  for (const name of ['app.json', 'app.config.json']) {
    const file = path.join(root, name);
    if (!existsSync(file)) {
      continue;
    }
    const json = parseJson(file);
    const expo = record(json.expo) ?? json;
    const locales = record(expo.locales);
    const entry = locales?.[locale];
    const paths = localePaths(entry);
    for (const relative of paths) {
      const absolute = path.resolve(root, relative);
      if (!existsSync(absolute)) {
        continue;
      }
      const text = descriptionFrom(parseJson(absolute));
      if (text) {
        return { text, source: path.relative(root, absolute) };
      }
    }
  }
  return undefined;
}

function readArb(root: string, locale: string): LocaleText | undefined {
  const file = path.join(root, 'lib', 'l10n', `app_${locale.replace('-', '_')}.arb`);
  if (!existsSync(file)) {
    return undefined;
  }
  const text = descriptionFrom(parseJson(file));
  if (!text) {
    return undefined;
  }
  return { text, source: path.relative(root, file) };
}

function readAndroidStrings(root: string, locale: string): LocaleText | undefined {
  const dir = androidValuesDir(root, locale);
  if (!dir) {
    return undefined;
  }
  const file = path.join(dir, 'strings.xml');
  if (!existsSync(file)) {
    return undefined;
  }
  const xml = readFileSync(file, 'utf8');
  const match = xml.match(
    /<string\s+name="(?:description|store_description|full_description)">([^<]*)<\/string>/,
  );
  const text = match?.[1]?.trim();
  if (!text) {
    return undefined;
  }
  return { text, source: path.relative(root, file) };
}

function androidValuesDir(root: string, locale: string): string | undefined {
  const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
  const [language, region] = locale.split('-');
  if (!language) {
    return undefined;
  }
  const candidates = region
    ? [path.join(res, `values-${language}-r${region}`), path.join(res, `values-${language}`)]
    : [path.join(res, `values-${language}`)];
  return candidates.find((dir) => existsSync(path.join(dir, 'strings.xml')));
}

function localePaths(entry: unknown): string[] {
  if (typeof entry === 'string' && entry.trim()) {
    return [entry];
  }
  const nested = record(entry);
  if (!nested) {
    return [];
  }
  const paths: string[] = [];
  for (const value of Object.values(nested)) {
    if (typeof value === 'string' && value.trim()) {
      paths.push(value);
    }
  }
  return paths;
}

function descriptionFrom(value: unknown): string | undefined {
  const current = record(value);
  if (!current) {
    return undefined;
  }
  for (const key of ['description', 'storeDescription', 'fullDescription']) {
    const text = current[key];
    if (typeof text === 'string' && text.trim() && !text.startsWith('@')) {
      return text.trim();
    }
  }
  for (const key of ['ios', 'android', 'expo']) {
    const nested = descriptionFrom(current[key]);
    if (nested) {
      return nested;
    }
  }
  return undefined;
}

function parseJson(file: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    return record(parsed) ?? {};
  } catch {
    return {};
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}
