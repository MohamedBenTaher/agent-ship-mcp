import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CorpusEntry, loadCorpus, validateCorpus } from '../src/corpus/manifest.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesRoot = path.join(repoRoot, 'fixtures');
const manifestFile = path.join(fixturesRoot, 'corpus', 'corpus.json');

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

function detectFramework(appPath: string): 'react-native' | 'flutter' | undefined {
  if (existsSync(path.join(appPath, 'pubspec.yaml'))) {
    return 'flutter';
  }
  const packageFile = path.join(appPath, 'package.json');
  if (existsSync(packageFile)) {
    const text = readFileSync(packageFile, 'utf8');
    if (/react-native|"expo"/.test(text)) {
      return 'react-native';
    }
  }
  return undefined;
}

function usage(message: string): never {
  throw new Error(
    `${message}\n\nUsage:\n  npm run corpus:add -- --app <path> --outcome accepted --listing <store-url> [--license <name>]\n  npm run corpus:add -- --app <path> --outcome rejected --cause "<text>" --expected <id,id> --provenance <url>\n\nOptional: --framework react-native|flutter --id <slug> --recorded YYYY-MM-DD`,
  );
}

function main(): void {
  const args = flags(process.argv.slice(2));
  const appPath = args.app ? path.resolve(args.app) : undefined;
  if (!appPath || !existsSync(appPath)) {
    usage('--app must point at an existing app directory');
  }
  const outcome = args.outcome;
  if (outcome !== 'accepted' && outcome !== 'rejected') {
    usage('--outcome must be "accepted" or "rejected"');
  }
  const framework =
    (args.framework as 'react-native' | 'flutter' | undefined) ?? detectFramework(appPath);
  if (!framework) {
    usage('could not detect the framework; pass --framework react-native or --framework flutter');
  }
  const recordedAt = args.recorded ?? new Date().toISOString().slice(0, 10);
  if (Number.isNaN(Date.parse(recordedAt))) {
    usage('--recorded must be an ISO date (YYYY-MM-DD)');
  }
  const documentedCauses =
    outcome === 'rejected' ? [args.cause].filter((value): value is string => Boolean(value)) : [];
  if (outcome === 'rejected' && documentedCauses.length === 0) {
    usage('a rejected entry needs --cause');
  }
  const expectedBlockerIds =
    outcome === 'rejected' && args.expected
      ? args.expected
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : [];
  if (outcome === 'rejected' && expectedBlockerIds.length === 0) {
    usage('a rejected entry needs --expected with at least one blocker id');
  }
  const provenance = outcome === 'accepted' ? args.listing : args.provenance;
  if (!provenance) {
    usage(
      outcome === 'accepted'
        ? 'an accepted entry needs --listing'
        : 'a rejected entry needs --provenance',
    );
  }
  if (!/^https?:\/\//.test(String(provenance))) {
    usage('--listing/--provenance must be an http(s) URL');
  }
  const slug = path
    .basename(appPath)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const entry: CorpusEntry = {
    id: args.id ?? `${slug}-${outcome}-${recordedAt}`,
    kind: 'app',
    appPath,
    framework,
    outcome,
    documentedCauses,
    expectedBlockerIds,
    source: {
      recordedAt,
      provenance: String(provenance),
      ...(args.license ? { licenseNote: args.license } : {}),
    },
    baseline: null,
  };
  const existing = loadCorpus(manifestFile, fixturesRoot);
  if (existing.entries.some((item) => item.id === entry.id)) {
    usage(`entry id "${entry.id}" already exists; pass --id with a new slug`);
  }
  const next = validateCorpus(
    { schema: 'agentship.corpus.v1', entries: [...existing.entries, entry] },
    fixturesRoot,
  );
  writeFileSync(manifestFile, `${JSON.stringify(next, null, 2)}\n`);
  process.stdout.write(
    `Added ${entry.id} (${entry.framework}, ${entry.outcome}) to fixtures/corpus/corpus.json\n`,
  );
  process.stdout.write(
    'Next: npm run corpus   # then commit the manifest and the report changes\n',
  );
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
