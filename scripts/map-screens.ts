import { discover, readProject } from '../src/project/read.js';
import { resolveProjectRoot } from '../src/project/root.js';
import { buildScreenMap, writeScreenMap } from '../src/screens/map.js';

function flags(argv: string[]): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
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
  if (!args.prompt && !args.screens) {
    throw new Error(
      'Usage: npm run map:screens -- --prompt "home, saved, settings" [--app <dir>]  (or --screens \'[{"name":"Home","features":["list"]}]\')',
    );
  }
  const root = resolveProjectRoot(args.app);
  const hit = discover(root).hits[0];
  if (!hit || hit.frameworks.length === 0) {
    throw new Error(`No React Native or Flutter app found at ${root}`);
  }
  const { project } = readProject(hit.root, hit.frameworks[0]!);
  let screens: Array<{ name: string; features?: string[]; route?: string }> | undefined;
  if (args.screens) {
    try {
      screens = JSON.parse(args.screens) as Array<{
        name: string;
        features?: string[];
        route?: string;
      }>;
    } catch {
      throw new Error('--screens must be valid JSON, for example \'[{"name":"Home"}]\'');
    }
  }
  const map = buildScreenMap({
    app: project.identity.displayName,
    framework: project.framework,
    prompt: args.prompt,
    screens,
  });
  const paths = writeScreenMap(root, map);
  process.stdout.write(
    `${JSON.stringify({ map, jsonPath: paths.jsonPath, markdownPath: paths.markdownPath }, null, 2)}\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
