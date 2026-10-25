import { type FlowProvider, generateCaptureFlow } from '../src/captures/flow.js';
import { discover, readProject } from '../src/project/read.js';
import { resolveProjectRoot } from '../src/project/root.js';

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

function appIdFrom(root: string): string | undefined {
  const hit = discover(root).hits[0];
  if (!hit || hit.frameworks.length === 0) {
    return undefined;
  }
  const { project } = readProject(hit.root, hit.frameworks[0]!);
  return project.identity.ios?.bundleId ?? project.identity.android?.applicationId;
}

async function main(): Promise<void> {
  const args = flags(process.argv.slice(2));
  const prompt = args.prompt;
  const provider = args.provider;
  if (!prompt || !prompt.trim()) {
    throw new Error(
      'Usage: npm run capture:flow -- --prompt "..." --provider maestro|flutter|detox [--app <dir>] [--app-id <id>]',
    );
  }
  if (provider !== 'maestro' && provider !== 'flutter' && provider !== 'detox') {
    throw new Error('--provider must be one of: maestro, flutter, detox');
  }
  const root = resolveProjectRoot(args.app);
  const result = generateCaptureFlow(root, {
    prompt,
    provider: provider as FlowProvider,
    appId: args['app-id'] ?? appIdFrom(root),
    applicationId: args['application-id'],
    outputDir: args['output-dir'],
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
