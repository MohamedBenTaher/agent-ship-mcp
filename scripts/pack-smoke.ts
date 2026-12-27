import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const exec = promisify(execFile);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EXPECTED_TOOLS = [
  'build_metadata',
  'capture_screenshots',
  'configure_store_credentials',
  'detect_project',
  'explain_store_error',
  'export_design_tokens',
  'export_launch_kit',
  'export_variant_board',
  'extract_design',
  'generate_capture_flow',
  'generate_privacy_policy',
  'generate_report',
  'get_packet',
  'import_design_tokens',
  'map_app_screens',
  'map_store_differences',
  'monitor',
  'open_review',
  'preflight',
  'push_design_tokens',
  'record_creative_pick',
  'record_review_decision',
  'render_feature_graphic',
  'render_screenshots',
  'rescue',
  'seal_packet',
  'submit',
  'verify',
];

async function main(): Promise<void> {
  const pkg = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
  };
  const tarball = path.join(repo, `${pkg.name}-${pkg.version}.tgz`);
  if (!existsSync(tarball)) {
    throw new Error(`Missing ${tarball}. Run npm pack so prepack can build dist/.`);
  }
  const stage = await mkdtemp(path.join(tmpdir(), 'agentship-pack-'));
  const home = path.join(stage, 'home');
  try {
    await exec('npm', ['install', '--omit=dev', tarball], { cwd: stage });
    const installed = path.join(stage, 'node_modules', pkg.name);
    const bin = path.join(stage, 'node_modules', '.bin', 'agentship-mcp');
    const dogfoodBin = path.join(stage, 'node_modules', '.bin', 'agentship-dogfood');
    const snapshotYaml = path.join(installed, 'docs', 'requirements', 'snapshot.yaml');
    if (!existsSync(bin)) {
      throw new Error('Packed install has no agentship-mcp bin');
    }
    if (!existsSync(dogfoodBin)) {
      throw new Error('Packed install has no agentship-dogfood bin');
    }
    if (!existsSync(path.join(installed, 'dist', 'index.js'))) {
      throw new Error('Packed install is missing dist/index.js');
    }
    if (!existsSync(snapshotYaml)) {
      throw new Error('Packed install is missing docs/requirements/snapshot.yaml');
    }
    // Packed artifact path exists only after npm install of the tarball.
    const snapshotModule = (await import(
      pathToFileURL(path.join(installed, 'dist', 'snapshot.js')).href
    )) as { loadSnapshot: () => { snapshot_version?: string } };
    const snapshot = snapshotModule.loadSnapshot();
    if (!snapshot.snapshot_version) {
      throw new Error('Packed server did not load a snapshot version');
    }
    const transport = new StdioClientTransport({
      command: bin,
      args: [],
      cwd: installed,
      env: { ...getDefaultEnvironment(), AGENTSHIP_HOME: home },
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const client = new Client({ name: 'agentship-pack-smoke', version: '0.0.0' });
    try {
      await client.connect(transport);
      const info = client.getServerVersion();
      if (info?.name !== 'agentship' || info?.version !== pkg.version) {
        throw new Error(
          `initialize returned ${JSON.stringify(info)}, expected agentship ${pkg.version}`,
        );
      }
      const listed = await client.listTools();
      const tools = listed.tools.map((tool) => tool.name).sort();
      if (tools.join(',') !== EXPECTED_TOOLS.join(',')) {
        throw new Error(`tools/list returned ${tools.join(', ')}`);
      }
    } finally {
      await client.close();
    }
    if (stderr.includes('BEGIN PRIVATE KEY') || stderr.includes('PRIVATE KEY')) {
      throw new Error('Packed server wrote key material to stderr');
    }
    // The installed bin goes through npm's symlink; a main-module check that
    // compares process.argv[1] raw would exit 0 silently.
    const dogfoodOut = path.join(stage, 'dogfood-report.md');
    const dogfood = await exec(
      dogfoodBin,
      ['--app', path.join(repo, 'fixtures', 'react-native-basic'), '--out', dogfoodOut],
      { cwd: stage, env: { ...process.env, AGENTSHIP_HOME: home } },
    );
    if (!dogfood.stdout.includes('Dogfood report:') || !existsSync(dogfoodOut)) {
      throw new Error(`Packed agentship-dogfood bin produced no report: ${dogfood.stdout}`);
    }
    process.stdout.write(
      `packed ${pkg.name}@${pkg.version} initialize ok, tools/list ${EXPECTED_TOOLS.length}, snapshot ${snapshot.snapshot_version}, dogfood bin ok\n`,
    );
  } finally {
    await rm(stage, { recursive: true, force: true });
    await rm(tarball, { force: true });
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
