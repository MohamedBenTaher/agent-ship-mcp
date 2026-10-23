import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Finding, Project, Store } from '../domain.js';
import { agentshipHome } from '../home.js';
import {
  detectProject,
  runBuildMetadata,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
} from '../pipeline.js';
import { loadSnapshot } from '../snapshot.js';

export type DogfoodOptions = {
  appPath: string;
  capturesDir?: string;
  stores?: Store[];
  locales?: string[];
};

export type DogfoodReport = {
  generatedAt: string;
  appPath: string;
  home: string;
  snapshotVersion: string;
  framework?: Project['framework'];
  displayName?: string;
  version?: string;
  bundleId?: string;
  applicationId?: string;
  stores: Store[];
  locales: string[];
  findings: Finding[];
  renderedAssets: Array<{ slot: string; width: number; height: number; path: string }>;
  nextSteps: string[];
  markdown: string;
};

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg']);

export async function runDogfood(options: DogfoodOptions): Promise<DogfoodReport> {
  const appPath = path.resolve(options.appPath);
  if (!existsSync(appPath)) {
    throw new Error(`--app does not exist: ${appPath}`);
  }
  const findings: Finding[] = [];
  const renderedAssets: DogfoodReport['renderedAssets'] = [];
  const snapshot = loadSnapshot();
  const detected = await detectProject(appPath);
  findings.push(...detected.findings);
  const project = detected.chosen;
  const generatedAt = new Date().toISOString();
  const base: DogfoodReport = {
    generatedAt,
    appPath,
    home: agentshipHome(),
    snapshotVersion: snapshot.snapshot_version,
    stores: options.stores ?? storesFor(project),
    locales: options.locales ?? localesFor(project),
    findings,
    renderedAssets,
    nextSteps: [],
    markdown: '',
  };
  if (!project) {
    base.nextSteps = [
      'Detection did not find one app. Fix the blockers above, then run the command again.',
      'For a monorepo, pass --app pointing at the single app directory.',
    ];
    base.markdown = renderMarkdown(base);
    return base;
  }

  base.framework = project.framework;
  base.displayName = project.identity.displayName;
  base.version = project.identity.version;
  base.bundleId = project.identity.ios?.bundleId;
  base.applicationId = project.identity.android?.applicationId;

  const metadata = await runBuildMetadata({
    projectRoot: appPath,
    locales: base.locales,
    stores: base.stores,
  });
  findings.push(...metadata.findings);

  const captures = capturesFrom(options.capturesDir);
  if (captures.length > 0) {
    const captions = captures.map((capture) => ({
      captureId: capture.id,
      locale: base.locales[0] ?? 'en-US',
      headline: project.identity.displayName,
      subhead: firstSentence(project.description ?? '').slice(0, 80),
    }));
    const screenshots = await runRenderScreenshots({
      projectRoot: appPath,
      stores: base.stores,
      captures,
      captions,
    });
    for (const asset of screenshots.assets) {
      renderedAssets.push({
        slot: asset.slot,
        width: asset.width,
        height: asset.height,
        path: asset.path,
      });
    }
    if (base.stores.includes('google')) {
      const feature = await runRenderFeature({
        projectRoot: appPath,
        locale: base.locales[0] ?? 'en-US',
        headline: project.identity.displayName,
        subhead: firstSentence(project.description ?? '').slice(0, 80),
      });
      if (feature.asset) {
        renderedAssets.push({
          slot: feature.asset.slot,
          width: feature.asset.width,
          height: feature.asset.height,
          path: feature.asset.path,
        });
      }
    }
  }

  const gate = await runPreflight({
    projectRoot: appPath,
    stores: base.stores,
    locales: base.locales,
  });
  findings.push(...gate.findings);

  base.nextSteps = nextStepsFor(base, Boolean(options.capturesDir));
  base.markdown = renderMarkdown(base);
  return base;
}

function storesFor(project: Project | undefined): Store[] {
  if (!project) {
    return ['apple', 'google'];
  }
  const stores: Store[] = [];
  if (project.platforms.includes('ios')) {
    stores.push('apple');
  }
  if (project.platforms.includes('android')) {
    stores.push('google');
  }
  return stores.length > 0 ? stores : ['apple', 'google'];
}

function localesFor(project: Project | undefined): string[] {
  if (project && project.locales.length > 0) {
    return project.locales;
  }
  return ['en-US'];
}

function capturesFrom(
  directory: string | undefined,
): Array<{ id: string; path: string; locale: string }> {
  if (!directory) {
    return [];
  }
  const resolved = path.resolve(directory);
  if (!existsSync(resolved)) {
    throw new Error(`--captures does not exist: ${resolved}`);
  }
  return readdirSync(resolved)
    .filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .sort()
    .map((name, index) => ({
      id: `capture-${index + 1}`,
      path: path.join(resolved, name),
      locale: 'en-US',
    }));
}

function firstSentence(source: string): string {
  const sentence = source.split(/(?<=\.)\s/)[0] ?? source;
  return sentence.replace(/\s+/g, ' ').trim();
}

function nextStepsFor(report: DogfoodReport, hasCaptures: boolean): string[] {
  const steps: string[] = [];
  if (!hasCaptures) {
    steps.push(
      `Add screenshots: npm run dogfood -- --app "${report.appPath}" --captures /path/to/screenshots`,
    );
  }
  const blockers = report.findings.filter((item) => item.severity === 'blocker');
  if (blockers.length > 0) {
    steps.push(`Fix ${blockers.length} blocker(s) above; every row has a fix.`);
  }
  if (report.findings.some((item) => item.id === 'design.tokens.inferred')) {
    steps.push('Add agentship.tokens.json for exact colors and fonts instead of inferred ones.');
  }
  steps.push(
    'Privacy: call map_store_differences with your real data practices; do not guess on-device vs collected.',
    'Full flow in Cursor / Claude Code: detect_project → extract_design → preflight → render screenshots → build_metadata → map_store_differences → seal_packet → open_review → record_review_decision → submit.',
    'Before submitting, run the verify tool on the sealed packet (recorded fixtures or a live read with AGENTSHIP_ALLOW_LIVE_READ=1).',
    `When the app is live on a store, record it: npm run corpus:add -- --app "${report.appPath}" --outcome accepted --listing <store-url> --license <name>`,
  );
  return steps;
}

function renderMarkdown(report: DogfoodReport): string {
  const lines = [
    '# AgentShipMCP dogfood report',
    '',
    `Generated: ${report.generatedAt}`,
    `App: ${report.appPath}`,
    `Framework: ${report.framework ?? 'not detected'}`,
    `Display name: ${report.displayName ?? '—'}${report.version ? ` (version ${report.version})` : ''}`,
    `Bundle id: ${report.bundleId ?? '—'}`,
    `Application id: ${report.applicationId ?? '—'}`,
    `Stores: ${report.stores.join(', ')}`,
    `Locales: ${report.locales.join(', ')}`,
    `Snapshot: ${report.snapshotVersion}`,
    `State home: ${report.home}`,
    '',
    '## Findings',
    '',
  ];
  if (report.findings.length === 0) {
    lines.push('No findings.');
  } else {
    lines.push('| Severity | Id | Store | Fix |', '| --- | --- | --- | --- |');
    for (const item of report.findings) {
      lines.push(
        `| ${item.severity} | ${item.id} | ${item.store} | ${item.fix.replaceAll('|', '/')} |`,
      );
    }
  }
  const blockers = report.findings.filter((item) => item.severity === 'blocker');
  const warnings = report.findings.filter((item) => item.severity === 'warning');
  lines.push('', `Blockers: ${blockers.length} · Warnings: ${warnings.length}`, '');
  if (report.renderedAssets.length > 0) {
    lines.push('## Rendered assets', '', '| Slot | Size | File |', '| --- | --- | --- |');
    for (const asset of report.renderedAssets) {
      lines.push(`| ${asset.slot} | ${asset.width}×${asset.height} | ${asset.path} |`);
    }
    lines.push('');
  }
  lines.push('## Next steps', '');
  for (const [index, step] of report.nextSteps.entries()) {
    lines.push(`${index + 1}. ${step}`);
  }
  lines.push('');
  return lines.join('\n');
}
