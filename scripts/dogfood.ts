import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { runDogfood } from '../src/dogfood/run.js';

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

async function main(): Promise<void> {
  const args = flags(process.argv.slice(2));
  if (!args.app) {
    throw new Error(
      'Usage: npm run dogfood -- --app /path/to/app [--captures /path/to/screenshots] [--stores apple,google] [--locales en-US] [--out dogfood-report.md]',
    );
  }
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
  const report = await runDogfood({
    appPath: args.app,
    capturesDir: args.captures,
    stores,
    locales,
  });
  const outFile = path.resolve(args.out ?? 'dogfood-report.md');
  writeFileSync(outFile, report.markdown);
  process.stdout.write(
    `Dogfood report: ${outFile}\n` +
      `Framework: ${report.framework ?? 'not detected'} · Stores: ${report.stores.join(', ')}\n` +
      `Blockers: ${report.findings.filter((item) => item.severity === 'blocker').length} · ` +
      `Warnings: ${report.findings.filter((item) => item.severity === 'warning').length}\n`,
  );
  for (const [index, step] of report.nextSteps.entries()) {
    process.stdout.write(`${index + 1}. ${step}\n`);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
