#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultProjectRoot } from '../project/root.js';
import { renderReportHtml } from '../report/html.js';
import { runDogfood } from './run.js';

type Flags = Record<string, string | undefined>;

function flags(argv: string[]): Flags {
  const out: Flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token?.startsWith('--')) {
      continue;
    }
    const value = argv[index + 1];
    out[token.slice(2)] = value && !value.startsWith('--') ? value : 'true';
  }
  return out;
}

export async function runCli(argv: string[]): Promise<void> {
  const args = flags(argv);
  const stores = args.stores
    ? args.stores
        .split(',')
        .map((store) => store.trim())
        .filter((store): store is 'apple' | 'google' => store === 'apple' || store === 'google')
    : undefined;
  const locales = args.locales
    ? args.locales
        .split(',')
        .map((locale) => locale.trim())
        .filter((locale) => locale.length > 0)
    : undefined;
  const appPath = args.app ?? defaultProjectRoot();
  const report = await runDogfood({
    appPath,
    capturesDir: args.captures,
    stores,
    locales,
    capture: args.capture === 'true',
  });
  const outFile = path.resolve(args.out ?? 'dogfood-report.md');
  writeFileSync(outFile, report.markdown);
  const htmlFile = outFile.replace(/\.md$/, '.html');
  writeFileSync(htmlFile, await renderReportHtml(report));
  const blockers = report.findings.filter((item) => item.severity === 'blocker').length;
  const warnings = report.findings.filter((item) => item.severity === 'warning').length;
  process.stdout.write(
    `Dogfood report: ${outFile}\n` +
      `HTML report: ${htmlFile}\n` +
      `App: ${report.appPath}\n` +
      `Framework: ${report.framework ?? 'not detected'} · Stores: ${report.stores.join(', ')}\n` +
      `Blockers: ${blockers} · Warnings: ${warnings}\n`,
  );
  process.stdout.write(
    `Store facts to supply: ${report.groups.inputs.length} · project fixes: ${report.groups.project.length} · screenshots: ${report.groups.screenshots.length} · privacy: ${report.groups.privacy.length}\n`,
  );
  for (const [index, step] of report.nextSteps.entries()) {
    process.stdout.write(`${index + 1}. ${step}\n`);
  }
}

/** True when this module is the process entry, including through npm's bin symlink. */
export function isMainModule(entry: string | undefined, moduleUrl: string): boolean {
  if (!entry) {
    return false;
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isMainModule(process.argv[1], import.meta.url)) {
  runCli(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
