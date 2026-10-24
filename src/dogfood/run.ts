import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { captureFromProject } from '../captures/run.js';
import type { Finding, Project, Store } from '../domain.js';
import { agentshipHome } from '../home.js';
import {
  detectProject,
  runBuildMetadata,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
} from '../pipeline.js';
import { resolveProjectRoot } from '../project/root.js';
import { loadSnapshot } from '../snapshot.js';

export type DogfoodOptions = {
  /** Defaults to AGENTSHIP_PROJECT_ROOT, then the current working directory. */
  appPath?: string;
  capturesDir?: string;
  stores?: Store[];
  locales?: string[];
  /** Run the configured capture provider (including a command) before rendering. */
  capture?: boolean;
};

export type DogfoodGroup = 'inputs' | 'project' | 'screenshots' | 'privacy' | 'warnings';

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
  capturesSource?: string;
  hints: Record<string, string | string[]>;
  groups: Record<DogfoodGroup, Finding[]>;
  nextSteps: string[];
  markdown: string;
};

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg']);

const INPUT_IDS = new Set([
  'apple.privacy_policy_url.missing',
  'google.privacy_policy_url.missing',
  'apple.support_url.missing',
  'apple.marketing_url.missing',
  'asset.play_icon',
  'metadata.required.missing',
  'metadata.copy.ungrounded',
  'apple.demo_account.missing',
  'locale.draft_translation',
]);

const PROJECT_IDS = new Set([
  'project.identity.conflict',
  'project.identity.ios',
  'project.identity.android',
  'project.identity.dynamic_config',
  'project.framework.ambiguous',
  'project.root.missing',
  'design.splash.missing',
]);

/** Common places an app repo already keeps simulator screenshots. */
const CAPTURE_DIRECTORIES = [
  'screenshots',
  'assets/screenshots',
  'design/screenshots',
  'fastlane/screenshots',
  'docs/screenshots',
];

export async function runDogfood(options: DogfoodOptions = {}): Promise<DogfoodReport> {
  const appPath = resolveProjectRoot(options.appPath);
  if (!existsSync(appPath)) {
    throw new Error(`app directory does not exist: ${appPath}`);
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
    findings: [],
    renderedAssets,
    hints: {},
    groups: { inputs: [], project: [], screenshots: [], privacy: [], warnings: [] },
    nextSteps: [],
    markdown: '',
  };
  if (!project) {
    base.findings = normalizeFindings(dedupe(findings));
    base.nextSteps = [
      'Detection did not find one app. Fix the findings above, then run the command again.',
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

  let captures = capturesFrom(appPath, options.capturesDir);
  if (captures.length === 0) {
    const configured = project.storeHints.captures;
    if (configured?.provider === 'directory') {
      captures = capturesFrom(
        appPath,
        path.resolve(appPath, configured.directory ?? 'screenshots'),
      );
      if (captures.length > 0) {
        base.capturesSource = path.dirname(captures[0]?.path ?? '');
      }
    } else if (configured?.provider === 'command' && options.capture) {
      const run = await captureFromProject(project);
      findings.push(...run.findings);
      captures = run.captures.map((capture) => ({
        id: capture.id,
        path: capture.path,
        locale: base.locales[0] ?? 'en-US',
      }));
      if (run.output) {
        base.capturesSource = run.output;
      }
    }
  }
  if (captures.length > 0) {
    if (!options.capturesDir) {
      base.capturesSource = path.dirname(captures[0]?.path ?? '');
    }
    const captions = captures.map((capture, index) => ({
      captureId: capture.id,
      locale: base.locales[0] ?? 'en-US',
      headline: project.identity.displayName,
      subhead: firstSentence(project.description ?? '').slice(0, 80) || `Screenshot ${index + 1}`,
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

  base.findings = normalizeFindings(dedupe(findings));
  base.groups = groupFindings(base.findings);
  base.hints = projectHints(base);
  base.nextSteps = nextStepsFor(base);
  base.markdown = renderMarkdown(base);
  return base;
}

function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const item of findings) {
    const key = `${item.severity}|${item.id}|${item.store}|${item.field ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'blocker' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * The same gap can arrive twice: once as a dedicated blocker and once as
 * `metadata.required.missing` for the same field. Keep the specific one.
 */
function normalizeFindings(findings: Finding[]): Finding[] {
  const coveredFields = new Set<string>();
  for (const item of findings) {
    if (
      item.id === 'apple.privacy_policy_url.missing' ||
      item.id === 'google.privacy_policy_url.missing'
    ) {
      coveredFields.add('privacyPolicyUrl');
    }
    if (item.id === 'apple.support_url.missing') {
      coveredFields.add('supportUrl');
    }
  }
  return findings.filter(
    (item) =>
      !(
        item.id === 'metadata.required.missing' &&
        item.field !== undefined &&
        coveredFields.has(item.field)
      ),
  );
}

const AUTOMATION_DIRECTORIES = ['.maestro', 'e2e', '.e2e'];

function groupFindings(findings: Finding[]): DogfoodReport['groups'] {
  const groups: DogfoodReport['groups'] = {
    inputs: [],
    project: [],
    screenshots: [],
    privacy: [],
    warnings: [],
  };
  for (const item of findings) {
    if (item.severity === 'warning') {
      groups.warnings.push(item);
      continue;
    }
    if (item.id.startsWith('asset.capture') || item.id === 'asset.spec') {
      groups.screenshots.push(item);
    } else if (item.id.startsWith('privacy.')) {
      groups.privacy.push(item);
    } else if (INPUT_IDS.has(item.id)) {
      groups.inputs.push(item);
    } else if (PROJECT_IDS.has(item.id)) {
      groups.project.push(item);
    } else {
      groups.project.push(item);
    }
  }
  return groups;
}

function projectHints(report: DogfoodReport): Record<string, string | string[]> {
  const hints: Record<string, string | string[]> = {};
  const ids = new Set(report.findings.map((item) => item.id));
  if (ids.has('apple.privacy_policy_url.missing') || ids.has('google.privacy_policy_url.missing')) {
    hints.privacyPolicyUrl = 'https://TODO.example.com/privacy';
  }
  if (ids.has('apple.support_url.missing')) {
    hints.supportUrl = 'https://TODO.example.com/support';
  }
  if (
    report.findings.some(
      (item) => item.id === 'metadata.required.missing' && item.field === 'copyright',
    )
  ) {
    hints.copyright = `20${String(new Date().getFullYear()).slice(-2)} TODO`;
  }
  if (ids.has('asset.play_icon')) {
    hints.playIcon = 'assets/play-icon.png';
  }
  if (report.findings.some((item) => item.id === 'locale.defaulted')) {
    hints.locales = report.locales;
  }
  return hints;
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
  appPath: string,
  directory: string | undefined,
): Array<{ id: string; path: string; locale: string }> {
  const resolved = directory ? path.resolve(directory) : findCaptureDirectory(appPath);
  if (!resolved) {
    return [];
  }
  if (!existsSync(resolved)) {
    throw new Error(`captures directory does not exist: ${resolved}`);
  }
  return readdirSync(resolved)
    .filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .sort()
    .slice(0, 10)
    .map((name, index) => ({
      id: `capture-${index + 1}`,
      path: path.join(resolved, name),
      locale: 'en-US',
    }));
}

function findCaptureDirectory(appPath: string): string | undefined {
  for (const candidate of CAPTURE_DIRECTORIES) {
    const directory = path.join(appPath, candidate);
    if (!existsSync(directory)) {
      continue;
    }
    const images = readdirSync(directory).filter((name) =>
      IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()),
    );
    if (images.length > 0) {
      return directory;
    }
  }
  return undefined;
}

function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

function automationHint(appPath: string): string {
  const found = AUTOMATION_DIRECTORIES.filter((directory) =>
    existsSync(path.join(appPath, directory)),
  );
  if (found.length === 0) {
    return '';
  }
  return ` Automation flows found (${found.join(', ')}): run them against a simulator and export screenshots from the running build.`;
}

function firstSentence(source: string): string {
  const sentence = source.split(/(?<=\.)\s/)[0] ?? source;
  return sentence.replace(/\s+/g, ' ').trim();
}

function nextStepsFor(report: DogfoodReport): string[] {
  const steps: string[] = [];
  const { inputs, project, screenshots, privacy } = report.groups;
  if (Object.keys(report.hints).length > 0) {
    steps.push(
      `Create ${path.join(report.appPath, 'agentship.project.json')} with the snippet above, then re-run.`,
    );
  }
  if (project.length > 0) {
    steps.push(`Fix the project findings: ${project.map((item) => item.id).join(', ')}.`);
  }
  if (
    report.findings.some(
      (item) => item.id === 'capture.command.failed' || item.id === 'capture.empty',
    )
  ) {
    steps.push('Fix the configured capture command, then re-run with --capture.');
  } else if (
    report.appPath &&
    report.renderedAssets.length === 0 &&
    report.capturesSource === undefined
  ) {
    steps.push(
      'Configure `captures` in agentship.project.json (provider directory or command), then re-run with --capture.',
    );
  }
  if (screenshots.length > 0 || report.renderedAssets.length === 0) {
    steps.push(
      `Capture at least two phone screenshots from a running build and pass --captures <dir>; this run ${report.capturesSource ? `auto-used ${report.capturesSource}` : 'found no screenshot directory'}.`,
    );
  }
  if (privacy.length > 0) {
    steps.push(
      'File the privacy facts: call map_store_differences with your real data practices; never guess on-device vs collected.',
    );
  }
  if (report.findings.some((item) => item.id === 'design.tokens.inferred')) {
    steps.push('Add agentship.tokens.json for exact colors and fonts instead of inferred ones.');
  }
  if (inputs.length > 0) {
    const supply = [...new Set(inputs.map((item) => item.field ?? item.id))];
    steps.push(`Supply store facts: ${supply.join(', ')}.`);
  }
  steps.push(
    'Then run the MCP flow in Cursor / Claude Code from the app repo: detect_project → extract_design → preflight → render screenshots → build_metadata → map_store_differences → seal_packet → open_review → record_review_decision.',
    'Before submitting, run verify on the sealed packet (recorded fixtures or a live read with AGENTSHIP_ALLOW_LIVE_READ=1).',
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
  ];
  const blockerCount = report.findings.filter((item) => item.severity === 'blocker').length;
  const warningCount = report.findings.filter((item) => item.severity === 'warning').length;
  lines.push(
    '## Summary',
    '',
    `- ${plural(report.groups.inputs.length, 'store fact')} to supply (apply the snippet below)`,
    `- ${plural(report.groups.project.length, 'project fix', 'project fixes')}`,
    `- screenshots: ${report.renderedAssets.length > 0 ? `${report.renderedAssets.length} rendered` : 'not supplied — captures are required to render'}`,
    `- ${plural(report.groups.privacy.length, 'privacy item')}`,
    `- ${plural(report.groups.warnings.length, 'warning')}`,
    '',
    `Blockers: ${blockerCount} · Warnings: ${warningCount}`,
    '',
  );
  if (Object.keys(report.hints).length > 0) {
    lines.push(
      '## Store facts to supply',
      '',
      `Create \`agentship.project.json\` in the app root and fill the TODOs:`,
      '',
      '```json',
      JSON.stringify(report.hints, null, 2),
      '```',
      '',
    );
    const supply = new Map<string, { stores: Set<string>; fix: string }>();
    for (const item of report.groups.inputs) {
      const key = item.field ?? item.id;
      const entry = supply.get(key) ?? { stores: new Set<string>(), fix: item.fix };
      entry.stores.add(item.store);
      supply.set(key, entry);
    }
    for (const [key, entry] of supply) {
      lines.push(`- ${key} (${[...entry.stores].join(', ')}): ${entry.fix}`);
    }
    lines.push('');
  }
  if (report.groups.project.length > 0) {
    lines.push('## Project fixes', '', '| Id | Field | Fix |', '| --- | --- | --- |');
    for (const item of report.groups.project) {
      lines.push(`| ${item.id} | ${item.field ?? '—'} | ${item.fix.replaceAll('|', '/')} |`);
    }
    lines.push('');
  }
  if (report.groups.screenshots.length > 0 || report.renderedAssets.length === 0) {
    lines.push(
      '## Screenshots',
      '',
      `${report.capturesSource ? `Captures were auto-detected from \`${report.capturesSource}\`.` : 'No screenshot directory was auto-detected.'}${automationHint(report.appPath)}`,
      'The tool renders captures; it does not launch a simulator or synthesize a UI. Screenshot the running app, keep at least two phone images per store, then re-run with `--captures <dir>`.',
      '',
    );
  }
  if (report.groups.privacy.length > 0) {
    lines.push('## Privacy', '');
    for (const item of report.groups.privacy) {
      lines.push(`- ${item.id}: ${item.fix}`);
    }
    lines.push('');
  }
  if (report.renderedAssets.length > 0) {
    lines.push('## Rendered assets', '', '| Slot | Size | File |', '| --- | --- | --- |');
    for (const asset of report.renderedAssets) {
      lines.push(`| ${asset.slot} | ${asset.width}×${asset.height} | ${asset.path} |`);
    }
    lines.push('');
  }
  if (report.groups.warnings.length > 0) {
    lines.push('## Warnings', '', '| Id | Fix |', '| --- | --- |');
    for (const item of report.groups.warnings) {
      lines.push(`| ${item.id} | ${item.fix.replaceAll('|', '/')} |`);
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
