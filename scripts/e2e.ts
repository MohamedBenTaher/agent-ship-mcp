import { existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, type Stream } from 'node:stream';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import sharp from 'sharp';
import { loadSnapshot, pair } from '../src/snapshot.js';
import { stageFixture, writeCapture } from '../test/helpers.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const missingBuildMessage = 'dist/index.js is missing. Run the build first.';

type ToolText = { type: 'text'; text: string };

function isText(block: { type: string }): block is ToolText {
  return block.type === 'text';
}

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const result = await client.callTool({ name, arguments: args });
  const block = result.content.find(isText);
  if (!block) {
    throw new Error(`${name} returned no text content`);
  }
  if (result.isError) {
    throw new Error(`${name} failed: ${block.text}`);
  }
  return JSON.parse(block.text) as Record<string, unknown>;
}

async function measure(file: string): Promise<{
  path: string;
  width?: number;
  height?: number;
  bytes: number;
  hasAlpha?: boolean;
}> {
  const meta = await sharp(file).metadata();
  return {
    path: path.basename(file),
    width: meta.width,
    height: meta.height,
    bytes: statSync(file).size,
    hasAlpha: meta.hasAlpha,
  };
}

async function runProject(client: Client, fixture: string): Promise<Record<string, unknown>> {
  const root = await stageFixture(fixture);
  const captures = await mkdtemp(path.join(tmpdir(), `agentship-cap-${fixture}-`));
  try {
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    const detected = await callTool(client, 'detect_project', { projectRoot: root });
    const chosen = detected.chosen as
      | {
          framework?: string;
          identity?: {
            displayName?: string;
            version?: string;
            ios?: { bundleId?: string };
            android?: { applicationId?: string };
          };
        }
      | undefined;
    await callTool(client, 'extract_design', { projectRoot: root });
    const before = await callTool(client, 'preflight', {
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
    });
    const screenshots = await callTool(client, 'render_screenshots', {
      projectRoot: root,
      stores: ['apple', 'google'],
      captures: [
        { id: 'list', path: path.join(captures, 'one.png'), locale: 'en-US' },
        { id: 'detail', path: path.join(captures, 'two.png'), locale: 'en-US' },
      ],
      captions: [
        {
          captureId: 'list',
          locale: 'en-US',
          headline: 'The shared list',
          subhead: 'What the household needs',
        },
        {
          captureId: 'detail',
          locale: 'en-US',
          headline: 'One item',
          subhead: 'Checked off together',
        },
      ],
    });
    const feature = await callTool(client, 'render_feature_graphic', {
      projectRoot: root,
      locale: 'en-US',
      headline: 'Harbor',
      subhead: 'A shared shopping list',
    });
    const metadata = await callTool(client, 'build_metadata', {
      projectRoot: root,
      locales: ['en-US'],
      stores: ['apple', 'google'],
    });
    await callTool(client, 'map_store_differences', {
      projectRoot: root,
      encryptionInTransit: true,
      deletionMechanism: false,
      practices: [
        {
          dataTypeId: 'email',
          collected: true,
          shared: false,
          linkedToUser: true,
          usedForTracking: false,
          optional: false,
          ephemeral: false,
          purposes: ['app_functionality'],
        },
      ],
    });
    const gate = await callTool(client, 'preflight', {
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
    });
    const findings = (gate.findings as Array<{ id: string; severity: string }>) ?? [];
    const sealed = await callTool(client, 'seal_packet', {
      projectRoot: root,
      stores: ['apple', 'google'],
      locales: ['en-US'],
      confirmCopy: true,
      confirmPrivacy: true,
      requiresLogin: false,
      reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
      acknowledgeWarningIds: findings
        .filter((item) => item.severity === 'warning')
        .map((item) => item.id),
    });
    const packetId = sealed.packetId as string;
    const dir = sealed.dir as string;
    await expectLaunchKitRefusal(client, fixture, packetId, dir);
    const submitted = await callTool(client, 'submit', {
      packetId,
      stores: ['apple', 'google'],
      dryRun: true,
      confirmSubmit: false,
      release: 'manual',
    });
    const explained = await callTool(client, 'explain_store_error', {
      store: 'apple',
      rawText: 'METADATA_REJECTED The description is too long.',
      packetId,
    });
    const monitored = await callTool(client, 'monitor', { packetId });
    const launchKit = await callTool(client, 'export_launch_kit', { packetId });
    const review = await callTool(client, 'open_review', { packetId });
    const snapshot = loadSnapshot();
    const expected: Record<string, [number, number]> = {
      'apple.iphone': pair(snapshot.implementation_choices.apple_iphone_screenshot_px, 'iphone'),
      'play.phone': pair(snapshot.implementation_choices.play_phone_screenshot_px, 'phone'),
      'play.icon': pair(snapshot.google_play.icon.px, 'icon'),
      'play.feature_graphic': pair(snapshot.google_play.feature_graphic.px, 'feature'),
      'play.tablet7': pair(snapshot.implementation_choices.play_tablet7_screenshot_px, 'tablet7'),
      'play.tablet10': pair(
        snapshot.implementation_choices.play_tablet10_screenshot_px,
        'tablet10',
      ),
      'apple.ipad': pair(snapshot.implementation_choices.apple_ipad_screenshot_px, 'ipad'),
      'apple.icon': pair(snapshot.implementation_choices.apple_app_store_icon_px, 'app icon'),
      'apple.product_page_header': pair(
        snapshot.implementation_choices.apple_product_page_header_px,
        'header',
      ),
      'apple.search_results': pair(
        snapshot.implementation_choices.apple_search_results_px,
        'search',
      ),
    };
    const storeAccess = sealed.storeAccess as
      | { ask?: string; guides?: Array<{ store: string; steps: string[] }> }
      | undefined;
    if (!storeAccess?.ask || (storeAccess.guides ?? []).length !== 2) {
      throw new Error(`${fixture} seal_packet does not ask for the optional store API keys`);
    }
    if (!Array.isArray(sealed.actionPlan) || sealed.actionPlan.length === 0) {
      throw new Error(`${fixture} seal_packet has no actionPlan`);
    }
    const slots = new Set(
      ((screenshots.assets as Array<{ slot: string }>) ?? []).map((asset) => asset.slot),
    );
    for (const slot of [
      'apple.iphone',
      'apple.product_page_header',
      'apple.search_results',
      'play.phone',
      'play.tablet7',
      'play.tablet10',
    ]) {
      if (!slots.has(slot)) {
        throw new Error(`${fixture} did not render ${slot}`);
      }
    }
    const rendered = [
      ...((screenshots.assets as Array<{ slot: string; path: string }>) ?? []),
      ...((feature.asset as { slot: string; path: string } | undefined)
        ? [feature.asset as { slot: string; path: string }]
        : []),
    ];
    const assets = [];
    for (const asset of rendered) {
      const measured = await measure(asset.path);
      const target = expected[asset.slot];
      if (!target || measured.width !== target[0] || measured.height !== target[1]) {
        throw new Error(
          `${fixture} ${asset.slot} is ${measured.width}×${measured.height}, snapshot wants ${target?.[0]}×${target?.[1]}`,
        );
      }
      if (asset.slot !== 'play.icon' && measured.hasAlpha !== false) {
        throw new Error(`${fixture} ${asset.slot} still has an alpha channel`);
      }
      assets.push({ slot: asset.slot, ...measured });
    }
    const sheet = await readFile(path.join(dir, 'copy-sheet.md'), 'utf8');
    const manifest = sealed.manifest as {
      id?: string;
      submittable?: boolean;
      stage?: string;
      stores?: string[];
      schemaVersion?: string;
    };
    const drafts =
      (metadata.drafts as Array<{ store: string; fields: Record<string, string> }>) ?? [];
    return {
      fixture,
      framework: chosen?.framework,
      displayName: chosen?.identity?.displayName,
      version: chosen?.identity?.version,
      bundleId: chosen?.identity?.ios?.bundleId,
      applicationId: chosen?.identity?.android?.applicationId,
      preflightBeforeAssets: summarizeFindings(before.findings),
      preflightAfterRender: summarizeFindings(gate.findings),
      assets,
      drafts: drafts.map((draft) => ({
        store: draft.store,
        name: draft.fields.name ?? draft.fields.title,
        description: (draft.fields.description ?? draft.fields.fullDescription ?? '').slice(0, 120),
      })),
      packet: {
        id: manifest.id,
        schemaVersion: manifest.schemaVersion,
        stage: manifest.stage,
        submittable: manifest.submittable,
        stores: manifest.stores,
        copySheetExcerpt: sheet.split('\n').slice(0, 24).join('\n'),
      },
      submit: submitted.results,
      monitor: monitored.states,
      explain: explained.translation,
      launchKit: {
        files: ((launchKit.files as string[]) ?? []).map((file) => path.basename(file)),
      },
      review: await assertReviewPage(fixture, review, {
        name: chosen?.identity?.displayName ?? '',
        packetId,
        stage: manifest.stage ?? '',
      }),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(captures, { recursive: true, force: true });
  }
}

async function expectLaunchKitRefusal(
  client: Client,
  fixture: string,
  packetId: string,
  dir: string,
): Promise<void> {
  try {
    await callTool(client, 'export_launch_kit', { packetId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('launch_kit.not_approved') || !message.includes('wrote nothing')) {
      throw new Error(`${fixture} launch kit refusal was ${message}`);
    }
    const kit = path.join(dir, 'launch-kit');
    try {
      await readFile(path.join(kit, 'status.md'), 'utf8');
    } catch {
      return;
    }
    throw new Error(`${fixture} wrote ${kit} before approval`);
  }
  throw new Error(`${fixture} exported a launch kit before approval`);
}

async function assertReviewPage(
  fixture: string,
  review: Record<string, unknown>,
  expected: { name: string; packetId: string; stage: string },
): Promise<{ path: string; url: string }> {
  const reviewPath = typeof review.path === 'string' ? review.path : '';
  const reviewUrl = typeof review.url === 'string' ? review.url : '';
  if (!reviewPath.endsWith(`${path.sep}review.html`) && !reviewPath.endsWith('/review.html')) {
    throw new Error(`${fixture} review path is ${reviewPath}`);
  }
  if (!reviewUrl.startsWith('file:')) {
    throw new Error(`${fixture} review url is not a file:// URL: ${reviewUrl}`);
  }
  const html = await readFile(reviewPath, 'utf8');
  const markers = [
    'id="risks"',
    'id="privacy"',
    'id="approval"',
    'id="packet-hash"',
    'record_review_decision',
    'packetHash',
    'App Store',
    'Google Play',
    'Full description',
    'Keywords',
    'Categories',
    'src="assets/',
    expected.name,
    expected.packetId,
    'shared list',
  ];
  for (const marker of markers) {
    if (!marker || !html.includes(marker)) {
      throw new Error(`${fixture} review page is missing ${marker}`);
    }
  }
  if (/<(script|link|img)\b[^>]*\b(?:src|href)\s*=\s*["']https?:/i.test(html)) {
    throw new Error(`${fixture} review page loads a network asset`);
  }
  if (expected.stage === 'sealed' && html.includes('NOT SUBMITTABLE')) {
    throw new Error(`${fixture} sealed review page says NOT SUBMITTABLE`);
  }
  return { path: reviewPath, url: reviewUrl };
}

function isConnectionClosed(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('Connection closed');
}

async function drainStderr(stream: Stream | null | undefined): Promise<void> {
  if (!(stream instanceof Readable) || stream.readableEnded) {
    return;
  }
  await Promise.race([
    new Promise<void>((resolve) => {
      stream.once('end', resolve);
      stream.once('close', resolve);
      stream.once('error', resolve);
    }),
    setTimeout(200),
  ]);
}

function summarizeFindings(value: unknown): { blockers: string[]; warnings: string[] } {
  const findings = (value as Array<{ id: string; severity: string }>) ?? [];
  return {
    blockers: findings.filter((item) => item.severity === 'blocker').map((item) => item.id),
    warnings: findings.filter((item) => item.severity === 'warning').map((item) => item.id),
  };
}

async function main(): Promise<void> {
  const server = path.join(repo, 'dist', 'index.js');
  if (!existsSync(server)) {
    throw new Error(missingBuildMessage);
  }
  const home = await mkdtemp(path.join(tmpdir(), 'agentship-e2e-'));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--disable-warning=ExperimentalWarning', server],
    cwd: repo,
    env: {
      ...getDefaultEnvironment(),
      AGENTSHIP_HOME: home,
      AGENTSHIP_RECORDED_STATES: 'apple=PENDING_DEVELOPER_RELEASE,google=inProgress',
    },
    stderr: 'pipe',
  });
  let stderr = '';
  const stderrStream = transport.stderr;
  stderrStream?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const client = new Client({ name: 'agentship-e2e', version: '0.1.0' });
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const tools = listed.tools.map((tool) => tool.name).sort();
    const expectedTools = [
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
    if (tools.join(',') !== expectedTools.join(',')) {
      throw new Error(
        `expected ${expectedTools.length} tools, found ${tools.length}: ${tools.join(', ')}`,
      );
    }
    const instructions = client.getInstructions() ?? '';
    if (!instructions.includes('configure_store_credentials')) {
      throw new Error('server instructions do not tell the agent to ask for store API keys');
    }
    const access = await callTool(client, 'configure_store_credentials', {});
    if (((access.guides as unknown[]) ?? []).length !== 2 || access.optional !== true) {
      throw new Error('configure_store_credentials does not return both store guides');
    }
    const projects = [
      await runProject(client, 'react-native-basic'),
      await runProject(client, 'flutter-basic'),
    ];
    for (const project of projects) {
      const files = (project.launchKit as { files?: string[] }).files ?? [];
      const ready =
        files.includes('status.md') && files.includes('post.md') && files.includes('preview.gif');
      if (!ready) {
        throw new Error(`${String(project.fixture)} launch kit files: ${files.join(', ')}`);
      }
    }
    const report = {
      tools,
      deferred: [],
      projects,
      stderr: stderr.trim(),
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    if (isConnectionClosed(error)) {
      await drainStderr(stderrStream);
      const captured = stderr.trim();
      if (captured) {
        process.stderr.write(`${captured}\n`);
      }
    }
    throw error;
  } finally {
    await client.close();
    await rm(home, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.message === missingBuildMessage) {
    process.stderr.write(`${missingBuildMessage}\n`);
    process.exit(1);
  }
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
