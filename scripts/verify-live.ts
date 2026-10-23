import type { Store } from '../src/domain.js';
import { mapStoreState } from '../src/monitor/machine.js';
import { selectStoreReader } from '../src/stores/reader.js';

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
  const bundleId = args['bundle-id'];
  const applicationId = args['application-id'];
  const requested: Store[] = [];
  if (bundleId || !applicationId) {
    requested.push('apple');
  }
  if (applicationId) {
    requested.push('google');
  }
  if (requested.length === 0) {
    throw new Error('pass --bundle-id and/or --application-id');
  }
  if (process.env.AGENTSHIP_ALLOW_LIVE_READ !== '1') {
    process.stderr.write(
      'Refusing to read live: set AGENTSHIP_ALLOW_LIVE_READ=1 and the store credential paths first.\n',
    );
    process.exit(2);
  }
  const reader = selectStoreReader();
  let failed = false;
  for (const store of requested) {
    const result = await reader.read({ store, bundleId, applicationId });
    if (result.ok) {
      process.stdout.write(
        `${JSON.stringify(
          {
            store,
            ok: true,
            source: result.source,
            raw: result.raw,
            internal: mapStoreState(store, result.raw),
            payloadHash: result.payloadHash,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      failed = true;
      process.stdout.write(
        `${JSON.stringify({ store, ok: false, reason: result.reason, detail: result.detail }, null, 2)}\n`,
      );
    }
  }
  process.stdout.write('Read-only check complete. No store write was attempted.\n');
  if (failed) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
