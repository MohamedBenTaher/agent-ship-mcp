import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { captureFromProject } from './captures/run.js';
import {
  appendStatus,
  countDescendants,
  latestStatuses,
  lineageRoot,
  listReviewDecisions,
  listSubmitSteps,
  loadAttempt,
  loadPacket,
  loadWork,
  saveAttempt,
  savePacket,
  saveProjectRecord,
  saveWork,
  statusCount,
} from './db.js';
import { dtcgToPartialTokens, tokensToAgentshipFile, tokensToDesignTokens } from './design/dtcg.js';
import {
  type FigmaFetch,
  fetchFigmaVariables,
  figmaVariablesToTokens,
  pushFigmaTokens,
} from './design/figma.js';
import { extractDesign } from './design/tokens.js';
import type { DogfoodReport } from './dogfood/run.js';
import {
  type Asset,
  blockers,
  type DataPractice,
  type Finding,
  finding,
  INTERNAL_STATUSES,
  type InternalStatus,
  isStoreConfirmedSource,
  type MetadataDraft,
  type PacketManifest,
  type PolicyAnswers,
  type Project,
  type StatusSource,
  type Store,
  sha256,
} from './domain.js';
import { agentshipHome, packetDir, workDir } from './home.js';
import { LaunchKitRefusal, type LaunchKitResult, writeLaunchKit } from './launch/kit.js';
import { buildMetadata } from './metadata/build.js';
import { launchKitAllowed } from './monitor/machine.js';
import { mockInternal, mockRaw } from './monitor/mock.js';
import { type Clock, isConfirmTerminal, runMonitorLoop } from './monitor/wait.js';
import { sealPacket } from './packet/seal.js';
import { checklistStepsFor } from './policy/checklist.js';
import { preflight } from './preflight/run.js';
import { generatePrivacyPolicy } from './privacy/policy.js';
import { projectPrivacy } from './privacy/project.js';
import { appRenderedDir } from './project/paths.js';
import { discover, missingIdentity, projectKey, readProject } from './project/read.js';
import { renderHtmlPanels } from './render/html-panels.js';
import {
  type CaptionInput,
  type CaptureInput,
  featureGraphicTargets,
  panelTargets,
  renderFeatureGraphic,
  renderScreenshots,
  screenshotSlots,
} from './render/render.js';
import { dedupe, groupFindings, normalizeFindings } from './report/groups.js';
import { type ReportExtras, renderReportHtml } from './report/html.js';
import { applyRescueEdits, draftsFromManifest } from './rescue/apply.js';
import {
  approvalGap,
  approvalManualStep,
  type RecordedReview,
  type ReviewDecision,
  recordReviewDecision,
} from './review/decision.js';
import { writeReviewPage } from './review/page.js';
import { readScreenMap } from './screens/map.js';
import { loadSnapshot } from './snapshot.js';
import { appleCredsFromEnv, planFor, playCredsFromEnv, requestHash } from './stores/clients.js';
import { fetchHttpClient, type HttpClient } from './stores/http.js';
import {
  type ExecutedStep,
  pollLiveStore,
  reconcileAmbiguousAttempt,
  runLiveStore,
} from './stores/live.js';
import { liveRequestHash } from './stores/reconcile.js';
import { explainStoreError, rescueAllowed, type Translation } from './translate/translate.js';

/** Three child packets for one store version. The next rescue returns rescue.limit. */
const MAX_RESCUE_CHILDREN = 3;

export async function detectProject(projectRoot: string): Promise<{
  candidates: Array<{ root: string; framework: Project['framework'] }>;
  chosen?: Project;
  findings: Finding[];
}> {
  const discovered = discover(projectRoot);
  const findings = [...discovered.findings];
  if (discovered.hits.length === 0) {
    findings.push({
      id: 'project.root.missing',
      severity: 'blocker',
      store: 'project',
      stage: 'detect',
      message: 'No React Native or Flutter app was found.',
      fix: 'Point projectRoot at the app, or at a repo whose apps/ or packages/ directory contains one.',
    });
    return { candidates: [], findings };
  }
  if (discovered.hits.length > 1 || (discovered.hits[0]?.frameworks.length ?? 0) > 1) {
    const candidates = discovered.hits.flatMap((hit) =>
      hit.frameworks.map((framework) => ({ root: hit.root, framework })),
    );
    findings.push({
      id: 'project.framework.ambiguous',
      severity: 'blocker',
      store: 'project',
      stage: 'detect',
      message: 'More than one app or framework matched. Pick one root.',
      fix: 'Pass the directory of a single React Native or Flutter app.',
    });
    return { candidates, findings };
  }
  const hit = discovered.hits[0];
  const framework = hit?.frameworks[0];
  if (!hit || !framework) {
    return { candidates: [], findings };
  }
  const read = readProject(hit.root, framework);
  const design = await extractDesign(read.project);
  const project = { ...read.project, design: design.tokens };
  findings.push(...read.findings, ...design.findings);
  const key = projectKey(project.root);
  saveProjectRecord(key, project);
  return { candidates: [{ root: project.root, framework }], chosen: project, findings };
}

export async function extractProjectDesign(
  projectRoot: string,
  backgroundPath?: string,
): Promise<{ tokens: Project['design']; filesRead: string[]; findings: Finding[] }> {
  const project = await requireProject(projectRoot);
  const design = await extractDesign(project, backgroundPath);
  const next = { ...project, design: design.tokens };
  const key = projectKey(project.root);
  saveProjectRecord(key, next);
  return design;
}

export async function runPreflight(input: {
  projectRoot: string;
  stores: Store[];
  locales: string[];
}): Promise<{ ok: boolean; findings: Finding[] }> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const drafts = loadWork<MetadataDraft[]>(key, 'drafts');
  const assets = loadWork<Asset[]>(key, 'assets');
  const captions = loadWork<CaptionInput[]>(key, 'captions');
  return preflight({
    project,
    stores: input.stores,
    locales: input.locales,
    drafts,
    assets,
    captions,
  });
}

export async function runRenderScreenshots(input: {
  projectRoot: string;
  stores: Store[];
  captures?: CaptureInput[];
  captions?: CaptionInput[];
  /** Target locales: expand to captures/captions in each covered language. */
  locales?: string[];
  backend?: 'vector' | 'html';
  /** Agent-authored HTML with .panel elements; overrides composed rendering. */
  panelHtmlPath?: string;
}): Promise<{ assets: Asset[]; findings: Finding[] }> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  if (input.panelHtmlPath) {
    const locales = input.locales?.length ? input.locales : [project.locales[0] ?? 'en-US'];
    const targets = panelTargets(project, input.stores);
    const rendered = await renderHtmlPanels({
      htmlPath: path.resolve(project.root, input.panelHtmlPath),
      slots: targets.slots,
      optionalSlots: targets.optionalSlots,
      locales,
      defaultLocale: project.locales[0] ?? 'en-US',
      outputDir: path.join(workDir(key), 'rendered'),
    });
    const published = publishRendered(project, rendered.assets);
    const previous = loadWork<Asset[]>(key, 'assets') ?? [];
    const replaced = new Set(published.map((asset) => `${asset.slot}|${asset.locale}`));
    const kept = previous.filter((asset) => !replaced.has(`${asset.slot}|${asset.locale}`));
    saveWork(key, 'assets', [...kept, ...published]);
    // Panels replace creative slots wholesale (including variants), so stale
    // picks from an earlier packet must not hide the new panel asset.
    const picks = loadWork<Record<string, string>>(key, 'creativePicks');
    if (picks) {
      let changed = false;
      for (const asset of published) {
        if (asset.slot !== 'apple.product_page_header' && asset.slot !== 'apple.search_results') {
          continue;
        }
        const pickKey = `${asset.slot}:${asset.locale}`;
        if (pickKey in picks) {
          delete picks[pickKey];
          changed = true;
        }
      }
      if (changed) {
        saveWork(key, 'creativePicks', picks);
      }
    }
    return { assets: published, findings: rendered.findings };
  }
  const captures = input.captures?.length ? input.captures : storedCaptures(key);
  if (captures.length === 0) {
    throw new Error(
      'No captures are available. Run capture_screenshots first, or pass captures explicitly. The renderer does not launch a simulator.',
    );
  }
  const expanded = expandCapturesForLocales(project, captures, input.captions, input.locales);
  if (expanded.captures.length === 0) {
    throw new Error(
      'No captures remain for the requested locales. Capture per locale or pass a translated caption for each locale.',
    );
  }
  const captions = input.captions?.length
    ? input.captions
    : defaultCaptions(project, expanded.captures);
  const rendered = await renderScreenshots({
    stores: input.stores,
    backend: input.backend,
    captures: expanded.captures,
    captions,
    project,
    outputDir: path.join(workDir(key), 'rendered'),
  });
  const published = publishRendered(project, rendered.assets);
  const previous = loadWork<Asset[]>(key, 'assets') ?? [];
  const kept = previous.filter((asset) => asset.slot === 'play.feature_graphic');
  saveWork(key, 'assets', [...kept, ...published]);
  saveWork(
    key,
    'captures',
    captures.map((capture) => ({
      id: capture.id,
      locale: capture.locale,
      sourcePath: capture.path,
    })),
  );
  saveCaptions(key, captions, (item) => item.captureId.startsWith('feature-graphic:'));
  return {
    assets: published,
    findings: [...expanded.findings, ...rendered.findings],
  };
}

/**
 * Expand captures to requested locales. A locale uses its own captures when
 * present; otherwise the primary-language capture is reused only when the
 * caller supplied a translated caption for that locale. Locales with neither
 * are skipped with a finding instead of silently shipping the wrong language.
 */
function expandCapturesForLocales(
  project: Project,
  captures: CaptureInput[],
  captions: CaptionInput[] | undefined,
  locales: string[] | undefined,
): { captures: CaptureInput[]; findings: Finding[] } {
  if (!locales?.length) {
    return { captures, findings: [] };
  }
  const baseLocale = project.locales[0] ?? captures[0]?.locale ?? 'en-US';
  const baseCaptures = captures.filter((item) => item.locale === baseLocale);
  const bases =
    baseCaptures.length > 0
      ? baseCaptures
      : captures.filter((item) => item.locale === captures[0]?.locale);
  const findings: Finding[] = [];
  const result: CaptureInput[] = [];
  for (const locale of locales) {
    if (locale === baseLocale) {
      result.push(...bases);
      continue;
    }
    const own = captures.filter((item) => item.locale === locale);
    if (own.length > 0) {
      result.push(...own);
      continue;
    }
    const hasCaption = (captions ?? []).some((item) => item.locale === locale);
    if (!hasCaption) {
      findings.push(
        finding({
          id: 'asset.locale.skipped',
          severity: 'warning',
          store: 'both',
          stage: 'assets',
          field: locale,
          message: `No capture or translated caption for locale ${locale}; it was skipped instead of publishing the primary language under another locale.`,
          fix: `Capture the app in ${locale} (name files with the locale, e.g. ${locale}/home.png) or pass a ${locale} caption to render_screenshots.`,
        }),
      );
      continue;
    }
    for (const base of bases) {
      result.push({ id: base.id, path: base.path, locale });
    }
  }
  return { captures: result, findings };
}

function storedCaptures(key: string): CaptureInput[] {
  const stored =
    loadWork<Array<{ id: string; locale: string; sourcePath: string }>>(key, 'captures') ?? [];
  return stored
    .filter((capture) => existsSync(capture.sourcePath))
    .map((capture) => ({ id: capture.id, path: capture.sourcePath, locale: capture.locale }));
}

function defaultCaptions(project: Project, captures: CaptureInput[]): CaptionInput[] {
  const map = readScreenMap(project.root);
  const fallbackSubhead = firstSentence(project.description ?? '');
  return captures.map((capture, index) => {
    const screen = map?.screens.find((item) => item.id === capture.id) ?? map?.screens[index];
    const features = screen?.features ?? [];
    return {
      captureId: capture.id,
      locale: capture.locale,
      headline: features[0] ?? (screen ? titleCase(screen.name) : project.identity.displayName),
      subhead: features.slice(1).join(' · ') || fallbackSubhead,
    };
  });
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .map((word) => (word.length > 0 ? word[0]!.toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function firstSentence(source: string): string {
  return (source.split(/(?<=\.)\s/)[0] ?? source).replace(/\s+/g, ' ').trim();
}

function publishRendered(project: Project, assets: Asset[]): Asset[] {
  const directory = appRenderedDir(project.root);
  mkdirSync(directory, { recursive: true });
  const counts = new Map<string, number>();
  return assets.map((asset) => {
    const base = `${asset.slot.replaceAll('.', '-')}-${asset.locale}`;
    const index = (counts.get(base) ?? 0) + 1;
    counts.set(base, index);
    const target = path.join(directory, `${base}-${index}.png`);
    copyFileSync(asset.path, target);
    return { ...asset, path: target };
  });
}

function renderFeatureAsset(project: Project, asset: Asset | undefined): Asset | undefined {
  if (!asset) {
    return undefined;
  }
  const [published] = publishRendered(project, [asset]);
  return published;
}

export async function runCaptureScreenshots(input: { projectRoot: string }): Promise<{
  provider: string;
  directory?: string;
  command?: string;
  captures: Array<{ id: string; path: string; width: number; height: number; sha256: string }>;
  findings: Finding[];
}> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const run = await captureFromProject(project);
  if (run.captures.length > 0) {
    saveWork(
      key,
      'captures',
      run.captures.map((capture) => ({
        id: capture.id,
        locale: capture.locale ?? project.locales[0] ?? 'en-US',
        sourcePath: capture.path,
      })),
    );
    saveWork(key, 'captureRun', {
      provider: run.provider,
      directory: run.directory,
      command: run.command,
      createdAt: new Date().toISOString(),
    });
  }
  return {
    provider: run.provider,
    directory: run.directory,
    command: run.command,
    captures: run.captures,
    findings: run.findings,
  };
}

export async function runRenderFeature(input: {
  projectRoot: string;
  locale?: string;
  headline?: string;
  subhead?: string;
  /** Render one feature graphic per locale (each needs its own translated copy). */
  locales?: string[];
  captions?: Array<{ locale: string; headline: string; subhead?: string }>;
  backend?: 'vector' | 'html';
  panelHtmlPath?: string;
}): Promise<{ asset?: Asset; assets: Asset[]; findings: Finding[] }> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const fallbackHeadline = input.headline ?? project.identity.displayName;
  const fallbackSubhead = input.subhead ?? firstSentence(project.description ?? '');
  const targets = input.captions?.length
    ? input.captions.map((item) => ({
        locale: item.locale,
        headline: item.headline,
        subhead: item.subhead ?? '',
      }))
    : (input.locales?.length ? input.locales : [input.locale ?? project.locales[0] ?? 'en-US']).map(
        (locale) => ({ locale, headline: fallbackHeadline, subhead: fallbackSubhead }),
      );
  if (input.panelHtmlPath) {
    const locales = [...new Set(targets.map((item) => item.locale))];
    const rendered = await renderHtmlPanels({
      htmlPath: path.resolve(project.root, input.panelHtmlPath),
      slots: featureGraphicTargets(),
      locales,
      defaultLocale: project.locales[0] ?? 'en-US',
      outputDir: path.join(workDir(key), 'rendered'),
    });
    if (rendered.assets.length === 0) {
      throw new Error(
        'panelHtmlPath rendered no panel for play.feature_graphic. Add a .panel with data-slot="play.feature_graphic" and the slot ratio (1024×500).',
      );
    }
    const published = publishRendered(project, rendered.assets);
    const previous = loadWork<Asset[]>(key, 'assets') ?? [];
    const kept = previous.filter((asset) => asset.slot !== 'play.feature_graphic');
    saveWork(key, 'assets', [...kept, ...published]);
    return { asset: published[0], assets: published, findings: rendered.findings };
  }
  const findings: Finding[] = [];
  const published: Asset[] = [];
  const featureCaptions: CaptionInput[] = [];
  for (const target of targets) {
    const rendered = await renderFeatureGraphic({
      locale: target.locale,
      headline: target.headline,
      subhead: target.subhead,
      project,
      backend: input.backend,
      outputDir: path.join(workDir(key), 'rendered'),
    });
    findings.push(...rendered.findings);
    const asset = renderFeatureAsset(project, rendered.asset);
    if (asset) {
      published.push(asset);
    }
    featureCaptions.push({
      captureId: `feature-graphic:${target.locale}`,
      locale: target.locale,
      headline: target.headline,
      subhead: target.subhead,
    });
  }
  const previous = loadWork<Asset[]>(key, 'assets') ?? [];
  const kept = previous.filter((asset) => asset.slot !== 'play.feature_graphic');
  saveWork(key, 'assets', [...kept, ...published]);
  saveCaptions(
    key,
    featureCaptions,
    (item) => !featureCaptions.some((next) => next.captureId === item.captureId),
  );
  return { asset: published[0], assets: published, findings };
}

function saveCaptions(
  key: string,
  next: CaptionInput[],
  keep: (item: CaptionInput) => boolean,
): void {
  const previous = loadWork<CaptionInput[]>(key, 'captions') ?? [];
  saveWork(key, 'captions', [...previous.filter(keep), ...next]);
}

export async function runBuildMetadata(input: {
  projectRoot: string;
  locales: string[];
  stores: Store[];
  sourceText?: string;
  changelog?: string;
}): Promise<{ drafts: MetadataDraft[]; findings: Finding[] }> {
  const project = await requireProject(input.projectRoot);
  const built = buildMetadata({ project, ...input });
  saveWork(projectKey(project.root), 'drafts', built.drafts);
  const checked = await preflight({
    project,
    stores: input.stores,
    drafts: built.drafts,
  });
  const findings = checked.findings.filter((item) => item.stage === 'metadata');
  return { drafts: built.drafts, findings };
}

export function runMapDifferences(input: {
  practices: DataPractice[];
  encryptionInTransit?: boolean;
  deletionMechanism?: boolean;
  projectRoot?: string;
}): ReturnType<typeof projectPrivacy> {
  const mapped = projectPrivacy(input);
  if (input.projectRoot) {
    const key = projectKey(path.resolve(input.projectRoot));
    saveWork(key, 'practices', input.practices);
    saveWork(key, 'privacyAnswers', {
      encryptionInTransit: input.encryptionInTransit,
      deletionMechanism: input.deletionMechanism,
    });
  }
  return mapped;
}

export async function runGeneratePrivacyPolicy(input: {
  projectRoot: string;
  packetId?: string;
  practices?: DataPractice[];
  companyName: string;
  contactEmail: string;
  effectiveDate: string;
  websiteUrl?: string;
  address?: string;
  retention?: string;
  thirdParties?: string[];
  childrenDirected?: boolean;
  jurisdiction?: string;
  outputPath?: string;
}): Promise<{ path: string; markdown: string; warnings: string[]; missing: string[] }> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const packet = input.packetId ? loadPacket(input.packetId) : undefined;
  const practices =
    input.practices ??
    packet?.manifest.privacy.practices ??
    loadWork<DataPractice[]>(key, 'practices') ??
    [];
  const answers =
    packet?.manifest.privacy.security ??
    loadWork<{ encryptionInTransit?: boolean; deletionMechanism?: boolean }>(
      key,
      'privacyAnswers',
    ) ??
    {};
  const draft = generatePrivacyPolicy({
    appName: project.identity.displayName,
    companyName: input.companyName,
    contactEmail: input.contactEmail,
    effectiveDate: input.effectiveDate,
    websiteUrl: input.websiteUrl,
    address: input.address,
    practices,
    permissions: project.permissions,
    encryptionInTransit: answers.encryptionInTransit,
    deletionMechanism: answers.deletionMechanism,
    retention: input.retention,
    thirdParties: input.thirdParties,
    childrenDirected: input.childrenDirected,
    jurisdiction: input.jurisdiction,
  });
  const target = input.outputPath
    ? path.resolve(project.root, input.outputPath)
    : path.join(project.root, 'agentship.privacy-policy.md');
  writeFileSync(target, draft.markdown);
  return {
    path: target,
    markdown: draft.markdown,
    warnings: draft.warnings,
    missing: draft.missing,
  };
}

export async function runGenerateReport(input: {
  projectRoot: string;
  packetId?: string;
  outputPath?: string;
}): Promise<{
  path: string;
  summary: {
    blockers: number;
    warnings: number;
    stores: Store[];
    framework: Project['framework'];
    packetId?: string;
  };
}> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const stores: Store[] = [];
  if (project.platforms.includes('ios')) {
    stores.push('apple');
  }
  if (project.platforms.includes('android')) {
    stores.push('google');
  }
  if (stores.length === 0) {
    stores.push('apple', 'google');
  }
  const locales = project.locales.length > 0 ? project.locales : ['en-US'];
  const captures =
    loadWork<Array<{ id: string; locale: string; sourcePath: string }>>(key, 'captures') ?? [];
  const captureRun = loadWork<{ provider: string; directory?: string; command?: string }>(
    key,
    'captureRun',
  );
  const assets = loadWork<Asset[]>(key, 'assets') ?? [];
  const drafts = loadWork<MetadataDraft[]>(key, 'drafts') ?? [];
  const practices = loadWork<DataPractice[]>(key, 'practices') ?? [];
  const gate = await preflight({ project, stores, locales, drafts, assets });
  const findings = normalizeFindings(dedupe(gate.findings));
  const policyPath = path.join(project.root, 'agentship.privacy-policy.md');
  const report: DogfoodReport = {
    generatedAt: new Date().toISOString(),
    appPath: project.root,
    home: agentshipHome(),
    snapshotVersion: loadSnapshot().snapshot_version,
    framework: project.framework,
    displayName: project.identity.displayName,
    version: project.identity.version,
    bundleId: project.identity.ios?.bundleId,
    applicationId: project.identity.android?.applicationId,
    stores,
    locales,
    findings,
    renderedAssets: assets.map((asset) => ({
      slot: asset.slot,
      width: asset.width,
      height: asset.height,
      path: asset.path,
    })),
    capturesSource: captureRun?.directory ?? captureRun?.command,
    hints: {},
    groups: groupFindings(findings),
    nextSteps: reportNextSteps({
      stores,
      locales,
      findings,
      assets,
      drafts,
      practices,
      hasPolicy: existsSync(policyPath),
      hasCaptures: captures.length > 0,
    }),
    markdown: '',
  };
  const extras: ReportExtras = {
    metadataDrafts: drafts,
    practices,
    privacyPolicyPath: existsSync(policyPath) ? policyPath : undefined,
  };
  if (input.packetId) {
    const loaded = loadPacket(input.packetId);
    if (loaded) {
      const decisions = listReviewDecisions(input.packetId);
      extras.packet = {
        id: loaded.manifest.id,
        hash: loaded.manifest.id,
        stores: loaded.manifest.stores,
        locales: loaded.manifest.locales,
        review: decisions.at(-1)?.decision,
        statuses: latestStatuses(input.packetId).map((status) => ({
          store: status.store,
          state: status.internal,
          source: status.source,
        })),
      };
    }
  }
  const html = await renderReportHtml(report, extras);
  const target = input.outputPath
    ? path.resolve(project.root, input.outputPath)
    : path.join(project.root, 'agentship-report.html');
  writeFileSync(target, html);
  return {
    path: target,
    summary: {
      blockers: findings.filter((item) => item.severity === 'blocker').length,
      warnings: findings.filter((item) => item.severity === 'warning').length,
      stores,
      framework: project.framework,
      packetId: input.packetId,
    },
  };
}

function reportNextSteps(input: {
  stores: Store[];
  locales: string[];
  findings: Finding[];
  assets: Asset[];
  drafts: MetadataDraft[];
  practices: DataPractice[];
  hasPolicy: boolean;
  hasCaptures: boolean;
}): string[] {
  const steps: string[] = [];
  if (!input.hasCaptures && input.assets.length === 0) {
    steps.push(
      'Run capture_screenshots (or generate_capture_flow to write a Maestro/Flutter/Detox flow), then render_screenshots.',
    );
  }
  if (input.drafts.length === 0) {
    steps.push('Run build_metadata to draft listing copy.');
  }
  if (input.practices.length === 0) {
    steps.push('Run map_store_differences with your data practices, then generate_privacy_policy.');
  }
  if (!input.hasPolicy) {
    steps.push(
      'Run generate_privacy_policy and host the resulting file, then set privacyPolicyUrl.',
    );
  }
  const blockers = input.findings.filter((item) => item.severity === 'blocker');
  if (blockers.length > 0) {
    steps.push(`Fix ${blockers.length} blocker(s) listed under Findings, then re-run preflight.`);
  }
  steps.push('Seal the packet, open_review, record_review_decision, then submit (dry-run first).');
  return steps;
}

export async function runExportDesignTokens(input: {
  projectRoot: string;
  format?: 'dtcg' | 'figma' | 'agentship';
  outputPath?: string;
}): Promise<{
  path: string;
  format: string;
  source: string;
  fontFamily: string;
  bundledFallback: boolean;
}> {
  const project = await requireProject(input.projectRoot);
  const design = await extractProjectDesign(input.projectRoot);
  const format = input.format ?? 'dtcg';
  const data =
    format === 'agentship'
      ? tokensToAgentshipFile(design.tokens, project.root)
      : tokensToDesignTokens(design.tokens, project.root, format === 'figma' ? 'figma' : 'dtcg');
  const target = input.outputPath
    ? path.resolve(project.root, input.outputPath)
    : format === 'agentship'
      ? path.join(project.root, 'agentship.tokens.json')
      : path.join(
          project.root,
          'agentship',
          format === 'figma' ? 'design-tokens.figma.json' : 'design-tokens.json',
        );
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(data, null, 2)}\n`);
  return {
    path: target,
    format,
    source: design.tokens.source,
    fontFamily: design.tokens.font.family,
    bundledFallback: design.tokens.font.bundledFallback,
  };
}

export async function runImportDesignTokens(input: {
  projectRoot: string;
  sourcePath?: string;
  figmaFileKey?: string;
  figmaFetch?: FigmaFetch;
}): Promise<{
  path: string;
  mapped: string[];
  warnings: string[];
  tokens: Project['design'];
  findings: Finding[];
}> {
  const project = await requireProject(input.projectRoot);
  let mapped: ReturnType<typeof dtcgToPartialTokens>;
  if (input.figmaFileKey) {
    const token = process.env.FIGMA_ACCESS_TOKEN;
    if (!token) {
      throw new Error(
        'FIGMA_ACCESS_TOKEN is not set. Create a Figma personal access token with file_content:read scope, or import a Figma Tokens JSON file with sourcePath instead.',
      );
    }
    const payload = await fetchFigmaVariables(input.figmaFileKey, token, input.figmaFetch);
    mapped = figmaVariablesToTokens(payload);
  } else if (input.sourcePath) {
    const file = path.resolve(project.root, input.sourcePath);
    if (!existsSync(file)) {
      throw new Error(`Design token file not found: ${file}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw new Error(`Design token file is not valid JSON: ${file}`);
    }
    mapped = dtcgToPartialTokens(parsed);
  } else {
    throw new Error(
      'Pass sourcePath (DTCG or Figma Tokens JSON) or figmaFileKey (live Figma import).',
    );
  }
  if (Object.keys(mapped.tokens).length === 0) {
    throw new Error(
      `No AgentShip tokens could be mapped from the import.${mapped.warnings.length ? ` Warnings: ${mapped.warnings.join('; ')}` : ''}`,
    );
  }
  const target = path.join(project.root, 'agentship.tokens.json');
  writeFileSync(target, `${JSON.stringify(mapped.tokens, null, 2)}\n`);
  const design = await extractProjectDesign(input.projectRoot);
  return {
    path: target,
    mapped: Object.keys(mapped.tokens),
    warnings: mapped.warnings,
    tokens: design.tokens,
    findings: design.findings,
  };
}

export async function runPushDesignTokensToFigma(input: {
  projectRoot: string;
  figmaFileKey: string;
  figmaFetch?: FigmaFetch;
}): Promise<{ fileKey: string; collectionId: string; created: string[]; updated: string[] }> {
  const token = process.env.FIGMA_ACCESS_TOKEN;
  if (!token) {
    throw new Error(
      'FIGMA_ACCESS_TOKEN is not set. Create a Figma personal access token with file variables read/write access (Enterprise plan may be required for writes), or use export_design_tokens {format:"figma"} for file-based sync.',
    );
  }
  const project = await requireProject(input.projectRoot);
  const design = await extractProjectDesign(input.projectRoot);
  return pushFigmaTokens({
    fileKey: input.figmaFileKey,
    token,
    tokens: design.tokens,
    projectRoot: project.root,
    fetchFn: input.figmaFetch,
  });
}

export async function runExportVariantBoard(input: {
  projectRoot: string;
  packetId?: string;
}): Promise<{
  dir: string;
  boardPath: string;
  boardHtmlPath: string;
  frames: number;
  packetId?: string;
}> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  let assets: Asset[];
  let sourceDir: string;
  let picks: Record<string, string> = {};
  if (input.packetId) {
    const loaded = loadPacket(input.packetId);
    if (!loaded) {
      throw new Error(`No packet ${input.packetId}`);
    }
    assets = loaded.manifest.assets;
    sourceDir = packetDir(input.packetId);
    picks = loaded.manifest.creativePicks ?? {};
  } else {
    assets = loadWork<Asset[]>(key, 'assets') ?? [];
    sourceDir = '';
    picks = loadWork<Record<string, string>>(key, 'creativePicks') ?? {};
  }
  const creatives = assets.filter(
    (asset) => asset.slot === 'apple.product_page_header' || asset.slot === 'apple.search_results',
  );
  if (creatives.length === 0) {
    throw new Error(
      'No creative variants to export. Run render_screenshots for an iOS target first.',
    );
  }
  const dir = input.packetId
    ? path.join(packetDir(input.packetId), 'variant-board')
    : path.join(project.root, 'agentship', 'variant-board');
  mkdirSync(dir, { recursive: true });
  const frames = creatives.map((asset) => {
    const source = path.isAbsolute(asset.path) ? asset.path : path.resolve(sourceDir, asset.path);
    if (!existsSync(source)) {
      throw new Error(`Variant source missing: ${source}`);
    }
    const variant = asset.variant ?? 'a';
    const file = `${asset.slot.replaceAll('.', '-')}-${asset.locale}-variant-${variant}.png`;
    copyFileSync(source, path.join(dir, file));
    return {
      slot: asset.slot,
      locale: asset.locale,
      variant,
      variantLabel: asset.variantLabel ?? '',
      file,
      width: asset.width,
      height: asset.height,
      picked: picks[`${asset.slot}:${asset.locale}`] === variant,
      pickCall: {
        tool: 'record_creative_pick',
        arguments: { slot: asset.slot, locale: asset.locale, variant },
      },
    };
  });
  const board = {
    schema: 'agentship.variant-board.v1' as const,
    packetId: input.packetId,
    exportedAt: new Date().toISOString(),
    picks,
    frames,
    instructions:
      'Create one design frame per entry (e.g. a Doop canvas frame or a Figma frame) using the listed image file. After the human picks a variant, call record_creative_pick with pickCall.arguments and re-seal.',
  };
  const boardPath = path.join(dir, 'board.json');
  writeFileSync(boardPath, `${JSON.stringify(board, null, 2)}\n`);
  const figures = frames
    .map(
      (frame) =>
        `<figure><img src="${frame.file}" alt="${frame.slot} ${frame.locale} variant ${frame.variant}"><figcaption>${frame.slot} · ${frame.locale} · Variant ${frame.variant.toUpperCase()}${frame.variantLabel ? ` · ${frame.variantLabel}` : ''}${frame.picked ? ' · Picked' : ''}</figcaption></figure>`,
    )
    .join('');
  const boardHtmlPath = path.join(dir, 'board.html');
  writeFileSync(
    boardHtmlPath,
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AgentShip variant board</title><style>body{font-family:system-ui,sans-serif;margin:24px;background:#f5f4f0;color:#17140f}h1{font-size:20px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}figure{margin:0;background:#fff;border:1px solid #e6e1d7;border-radius:12px;padding:10px}img{width:100%;height:auto;display:block;border-radius:8px}figcaption{font-size:13px;margin-top:8px;color:#5d574d}</style></head><body><h1>AgentShip variant board</h1><p>Pick a variant in your design tool, then call record_creative_pick and re-seal. Import this file or the sibling images into Doop, Paper, Figma or OpenPencil.</p><div class="grid">${figures}</div></body></html>\n`,
  );
  return { dir, boardPath, boardHtmlPath, frames: frames.length, packetId: input.packetId };
}

export async function runRecordCreativePick(input: {
  projectRoot: string;
  slot: 'apple.product_page_header' | 'apple.search_results';
  locale: string;
  variant: 'a' | 'b';
}): Promise<{ slot: string; locale: string; variant: string; picks: Record<string, string> }> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const assets = loadWork<Asset[]>(key, 'assets') ?? [];
  const exists = assets.some(
    (asset) =>
      asset.slot === input.slot && asset.locale === input.locale && asset.variant === input.variant,
  );
  if (!exists) {
    throw new Error(
      `No variant ${input.variant} for ${input.slot} (${input.locale}) in the current render. Run render_screenshots first.`,
    );
  }
  const picks = { ...(loadWork<Record<string, string>>(key, 'creativePicks') ?? {}) };
  picks[`${input.slot}:${input.locale}`] = input.variant;
  saveWork(key, 'creativePicks', picks);
  return { slot: input.slot, locale: input.locale, variant: input.variant, picks };
}

export async function runSeal(input: {
  projectRoot: string;
  stores: Store[];
  locales: string[];
  confirmCopy: boolean;
  confirmPrivacy: boolean;
  requiresLogin: boolean;
  reviewContact?: { name: string; email: string; phone: string; notes?: string };
  demoAccount?: { username: string; password: string };
  acknowledgeWarningIds?: string[];
  confirmedLocales?: string[];
  privacyAnswersEntered?: boolean;
  policyAnswers?: PolicyAnswers;
  parentPacketId?: string;
}): Promise<{ packetId?: string; dir?: string; manifest?: PacketManifest; findings: Finding[] }> {
  const project = await requireProject(input.projectRoot);
  const key = projectKey(project.root);
  const drafts = loadWork<MetadataDraft[]>(key, 'drafts') ?? [];
  const assets = loadWork<Asset[]>(key, 'assets') ?? [];
  const captures =
    loadWork<Array<{ id: string; locale: string; sourcePath: string }>>(key, 'captures') ?? [];
  const practices = loadWork<DataPractice[]>(key, 'practices') ?? [];
  const privacyAnswers = loadWork<{
    encryptionInTransit?: boolean;
    deletionMechanism?: boolean;
  }>(key, 'privacyAnswers');
  const parent = input.parentPacketId ? loadPacket(input.parentPacketId)?.manifest : undefined;
  const sealed = await sealPacket({
    project,
    projectKey: key,
    stores: input.stores,
    locales: input.locales,
    drafts,
    assets,
    captures,
    practices,
    encryptionInTransit:
      privacyAnswers?.encryptionInTransit ?? parent?.privacy.security.encryptionInTransit,
    deletionMechanism:
      privacyAnswers?.deletionMechanism ?? parent?.privacy.security.deletionMechanism,
    creativePicks: {
      ...(parent?.creativePicks ?? {}),
      ...(loadWork<Record<string, string>>(key, 'creativePicks') ?? {}),
    },
    confirmCopy: input.confirmCopy,
    confirmPrivacy: input.confirmPrivacy,
    requiresLogin: input.requiresLogin,
    reviewContact: input.reviewContact,
    demoAccount: input.demoAccount,
    acknowledgeWarningIds: input.acknowledgeWarningIds,
    confirmedLocales: input.confirmedLocales,
    privacyAnswersEntered: input.privacyAnswersEntered,
    policyAnswers: input.policyAnswers,
    parent,
  });
  savePacket(key, sealed.manifest);
  return {
    packetId: sealed.manifest.id,
    dir: sealed.dir,
    manifest: sealed.manifest,
    findings: sealed.findings,
  };
}

export async function runSubmit(input: {
  packetId: string;
  stores: Store[];
  dryRun: boolean;
  confirmSubmit: boolean;
  release: 'manual' | 'automatic';
  buildId?: string;
  playVersionCode?: number;
  playTrack?: string;
  playBundlePath?: string;
  playDataSafetyFiled?: boolean;
  http?: HttpClient;
  now?: () => Date;
}): Promise<{
  results: Array<{
    store: Store;
    status: InternalStatus;
    remoteIds: Record<string, string>;
    manualSteps: Array<{ title: string; detail: string }>;
    credentials: 'present' | 'missing';
    dryRun: boolean;
    submittable: boolean;
    executed: ExecutedStep[];
  }>;
}> {
  const loaded = loadPacket(input.packetId);
  if (!loaded) {
    throw new Error(`No packet ${input.packetId}`);
  }
  const gap = approvalGap(loaded.manifest);
  const results = [];
  for (const store of input.stores) {
    const plan = planFor(loaded.manifest, store, {
      release: input.release,
      playVersionCode: input.playVersionCode,
      playTrack: input.playTrack,
      playBundlePath: input.playBundlePath,
    });
    const key = input.dryRun ? `${input.packetId}:${store}:dry` : `${input.packetId}:${store}`;
    const manualSteps = manualStepsFor(loaded.manifest, store, plan.credentials);
    let status: InternalStatus = 'needs_human';
    let executed: ExecutedStep[] = [];
    let remoteIds: Record<string, string> = {};
    const live =
      loaded.manifest.submittable &&
      blockers(loaded.manifest.preflight).length === 0 &&
      !input.dryRun &&
      input.confirmSubmit &&
      gap.kind === 'ok' &&
      plan.credentials === 'present';
    if (!loaded.manifest.submittable || blockers(loaded.manifest.preflight).length > 0) {
      status = 'needs_human';
    } else if (input.dryRun || !input.confirmSubmit) {
      status = 'sealed';
    } else if (gap.kind !== 'ok') {
      // Confirmed submit is bound to a human approval of this exact manifest hash.
      // Dry-run does not require it. The file:// review page cannot record it.
      status = 'needs_human';
      manualSteps.unshift(approvalManualStep(loaded.manifest.id, gap));
    } else if (plan.credentials === 'missing') {
      status = 'needs_human';
      manualSteps.unshift({
        title: 'Credentials needed',
        detail:
          store === 'apple'
            ? 'Set AGENTSHIP_APPLE_KEY_ID, AGENTSHIP_APPLE_ISSUER_ID, and AGENTSHIP_APPLE_KEY_PATH. No Apple ID password is accepted.'
            : 'Set AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH. No Google account password is accepted.',
      });
    } else if (live) {
      const http = input.http ?? fetchHttpClient();
      const intended = liveRequestHash(loaded.manifest, store);
      const prior = loadAttempt(key);
      const ambiguous = prior?.status === 'submitting' && Object.keys(prior.remoteIds).length === 0;
      const reconciled = ambiguous
        ? await reconcileAmbiguousAttempt({
            manifest: loaded.manifest,
            store,
            http,
            requestHash: prior.requestHash ?? intended,
          })
        : 'absent';
      if (reconciled === 'drift') {
        status = 'needs_human';
        manualSteps.unshift({
          title: 'submit.drift',
          detail:
            store === 'apple'
              ? 'An in-flight App Store version was found and its body does not match this packet. No second version was created.'
              : 'An in-flight Play edit was found and its listings do not match this packet. No new edit was opened.',
        });
      } else {
        saveAttempt({
          key,
          packetId: input.packetId,
          store,
          dryRun: false,
          status: 'submitting',
          requestHash: prior?.requestHash ?? intended,
          responseHash: sha256('submitting'),
          remoteIds: {},
        });
        const result = await runLiveStore({
          manifest: loaded.manifest,
          store,
          http,
          now: input.now,
          release: input.release,
          buildId: input.buildId,
          playVersionCode: input.playVersionCode,
          playTrack: input.playTrack,
          playBundlePath: input.playBundlePath,
          playDataSafetyFiled: input.playDataSafetyFiled,
        });
        status = result.status;
        executed = result.executed;
        remoteIds = result.remoteIds;
        manualSteps.unshift(...result.manualSteps);
      }
    }
    const storedRequestHash = live ? liveRequestHash(loaded.manifest, store) : requestHash(plan);
    saveAttempt({
      key,
      packetId: input.packetId,
      store,
      dryRun: input.dryRun || !input.confirmSubmit,
      status,
      requestHash: storedRequestHash,
      responseHash: sha256(`${status}:${JSON.stringify(remoteIds)}`),
      remoteIds,
    });
    results.push({
      store,
      status,
      remoteIds,
      manualSteps,
      credentials: plan.credentials,
      dryRun: input.dryRun || !input.confirmSubmit,
      submittable: loaded.manifest.submittable,
      executed,
      notExecuted: plan.notExecuted,
      requests: plan.requests,
      release: input.release,
    });
  }
  return { results };
}

type MonitorState = {
  store: Store;
  internal: InternalStatus;
  raw: string;
  source: StatusSource;
  changed: boolean;
  terminal: boolean;
  credentialsNeeded: boolean;
  launchKit: boolean;
};

export async function runMonitor(
  packetId: string,
  options?: { http?: HttpClient; waitMs?: number; clock?: Clock; random?: () => number },
): Promise<{ states: MonitorState[] }> {
  const loaded = loadPacket(packetId);
  if (!loaded) {
    throw new Error(`No packet ${packetId}`);
  }
  const prior = latestStatuses(packetId);
  const alreadyTerminal = loaded.manifest.stores.every((store) => {
    const row = prior.find((item) => item.store === store);
    return row ? isConfirmTerminal(row.internal) : false;
  });
  const snapshot = await runMonitorLoop({
    waitMs: options?.waitMs,
    alreadyTerminal,
    clock: options?.clock,
    random: options?.random,
    poll: () => pollPacket(loaded.manifest, options),
  });
  return { states: snapshot.states };
}

async function pollPacket(
  manifest: PacketManifest,
  options?: { http?: HttpClient; clock?: Clock },
): Promise<{ states: MonitorState[]; retryAfterMs?: number }> {
  const states: MonitorState[] = [];
  let retryAfterMs: number | undefined;
  for (const store of manifest.stores) {
    const script = process.env.AGENTSHIP_MOCK_STATES;
    const recorded = process.env.AGENTSHIP_RECORDED_STATES;
    const credentialsNeeded = store === 'apple' ? !appleCredsFromEnv() : !playCredsFromEnv();
    let raw = 'local';
    let source: StatusSource = 'local';
    let internal: InternalStatus = credentialsNeeded ? 'needs_human' : 'unknown';
    if (script) {
      const index = statusCount(manifest.id, store);
      raw = mockRaw(script, store, index);
      source = 'rehearsal';
      internal = mockInternal(store, raw);
    } else if (recorded) {
      const index = statusCount(manifest.id, store);
      raw = mockRaw(recorded, store, index);
      source = 'recorded';
      internal = mockInternal(store, raw);
    } else if (!credentialsNeeded && listSubmitSteps(manifest.id, store).length > 0) {
      const polled = await pollLiveStore({
        manifest,
        store,
        http: options?.http ?? fetchHttpClient(),
        clock: options?.clock,
      });
      if (polled) {
        raw = polled.raw;
        internal = polled.internal;
        source = 'live';
        if (polled.retryAfterMs !== undefined) {
          retryAfterMs =
            retryAfterMs === undefined
              ? polled.retryAfterMs
              : Math.max(retryAfterMs, polled.retryAfterMs);
        }
      }
    }
    const changed = appendStatus({
      packetId: manifest.id,
      store,
      internal,
      raw,
      source,
      payloadHash: sha256(`${store}:${source}:${raw}:${internal}`),
    });
    states.push({
      store,
      internal,
      raw,
      source,
      changed,
      terminal: isConfirmTerminal(internal),
      credentialsNeeded: source === 'local' && credentialsNeeded,
      launchKit: isStoreConfirmedSource(source) && launchKitAllowed(internal),
    });
  }
  return retryAfterMs === undefined ? { states } : { states, retryAfterMs };
}

export function runExplain(input: { store: Store; rawText: string; code?: string }): {
  translation: Translation;
} {
  return { translation: explainStoreError(input) };
}

export async function runRescue(input: {
  packetId: string;
  store: Store;
  rawText: string;
  confirmCopy: boolean;
  confirmPrivacy: boolean;
}): Promise<{
  packetId?: string;
  priorSubmission?: { store: Store; executed: ExecutedStep[] };
  stopped?: { reason: string; translation: Translation };
}> {
  const loaded = loadPacket(input.packetId);
  if (!loaded) {
    throw new Error(`No packet ${input.packetId}`);
  }
  const translation = explainStoreError({ store: input.store, rawText: input.rawText });
  if (!rescueAllowed(translation)) {
    return {
      stopped: {
        reason: 'The rejection needs a new build or a person. No child packet was created.',
        translation,
      },
    };
  }
  if (countDescendants(lineageRoot(input.packetId)) >= MAX_RESCUE_CHILDREN) {
    return { stopped: { reason: 'rescue.limit', translation } };
  }
  if (!input.confirmCopy || !input.confirmPrivacy) {
    return {
      stopped: {
        reason: 'Confirm the revised copy and privacy answers before rescue writes a child.',
        translation,
      },
    };
  }
  const project = loadWork<Project>(loaded.projectKey, 'project');
  if (!project) {
    return {
      stopped: { reason: 'The project work directory for this packet is gone.', translation },
    };
  }
  const key = loaded.projectKey;
  const storedDrafts = loadWork<MetadataDraft[]>(key, 'drafts') ?? [];
  const edited = await applyRescueEdits({
    store: input.store,
    rawText: input.rawText,
    actions: translation.actions,
    drafts: draftsFromManifest(loaded.manifest, storedDrafts),
    assets: loadWork<Asset[]>(key, 'assets') ?? [],
    practices: loaded.manifest.privacy.practices,
    locales: loaded.manifest.locales,
  });
  const sealed = await sealPacket({
    project,
    projectKey: key,
    stores: loaded.manifest.stores,
    locales: edited.locales,
    drafts: edited.drafts,
    assets: edited.assets,
    practices: edited.practices,
    confirmCopy: true,
    confirmPrivacy: true,
    requiresLogin: loaded.manifest.requiresLogin,
    confirmedLocales: edited.locales.filter((locale) => !project.locales.includes(locale)),
    acknowledgeWarningIds: loaded.manifest.acknowledgedWarningIds,
    policyAnswers: loaded.manifest.policyAnswers,
    reviewContact: loaded.manifest.review,
    demoAccount: loaded.manifest.review?.demoUsername
      ? { username: loaded.manifest.review.demoUsername, password: '[redacted]' }
      : undefined,
    parent: loaded.manifest,
  });
  savePacket(key, sealed.manifest);
  const prior = listSubmitSteps(input.packetId, input.store).map((step) => ({
    store: input.store,
    operation: step.operation,
    resourceId: step.resourceId,
    at: step.createdAt,
  }));
  return {
    packetId: sealed.manifest.id,
    ...(prior.length > 0 ? { priorSubmission: { store: input.store, executed: prior } } : {}),
  };
}

async function requireProject(projectRoot: string): Promise<Project> {
  const key = projectKey(path.resolve(projectRoot));
  const saved = loadWork<Project>(key, 'project');
  if (saved) {
    return saved;
  }
  const detected = await detectProject(projectRoot);
  if (!detected.chosen) {
    throw new Error('Project could not be detected');
  }
  return detected.chosen;
}

function manualStepsFor(
  manifest: PacketManifest,
  store: Store,
  credentials: 'present' | 'missing',
): Array<{ title: string; detail: string }> {
  const steps: Array<{ title: string; detail: string }> = [];
  if (credentials === 'missing') {
    steps.push({
      title: 'Credentials needed',
      detail:
        'Dry-run can build the packet. A live store call needs an API key or service account on disk, passed by environment path.',
    });
  }
  for (const item of manifest.preflight.filter(
    (finding) =>
      finding.severity === 'blocker' &&
      (finding.store === store || finding.store === 'both' || finding.store === 'project'),
  )) {
    steps.push({ title: item.id, detail: item.fix });
  }
  if (store === 'apple') {
    steps.push({
      title: 'App record',
      detail:
        'Create the App Store Connect app record in the website if it does not exist. POST /v1/apps is unverified.',
    });
  } else {
    steps.push({
      title: 'First binary',
      detail:
        'Upload at least one app bundle in Play Console before the edits API will accept changes.',
    });
  }
  steps.push(...checklistStepsFor(manifest.consoleChecklist, store));
  return steps;
}

export function runOpenReview(packetId: string): { path: string; url: string } {
  const loaded = loadPacket(packetId);
  if (!loaded) {
    throw new Error(`No packet ${packetId}`);
  }
  return writeReviewPage(loaded.manifest);
}

export function runRecordReviewDecision(input: {
  packetId: string;
  decision: ReviewDecision;
  packetHash: string;
}): RecordedReview {
  const loaded = loadPacket(input.packetId);
  if (!loaded) {
    throw new Error(`No packet ${input.packetId}`);
  }
  return recordReviewDecision(loaded.manifest, {
    decision: input.decision,
    packetHash: input.packetHash,
  });
}

export function getPacket(packetId: string): {
  manifest: PacketManifest;
  status: Array<{ store: string; internal: string; raw: string; source: string }>;
} {
  const loaded = loadPacket(packetId);
  if (!loaded) {
    throw new Error(`No packet ${packetId}`);
  }
  return { manifest: loaded.manifest, status: latestStatuses(packetId) };
}

export async function runExportLaunchKit(packetId: string): Promise<LaunchKitResult> {
  const packet = getPacket(packetId);
  const detail = launchKitRefusalDetail(packet.manifest, packet.status);
  if (detail) {
    throw new LaunchKitRefusal(packetId, detail);
  }
  return writeLaunchKit({
    manifest: packet.manifest,
    status: packet.status,
    packetDirectory: packetDir(packet.manifest.id),
  });
}

function launchKitRefusalDetail(
  manifest: PacketManifest,
  status: Array<{ store: string; internal: string; source: string }>,
): string | undefined {
  if (manifest.stage !== 'sealed') {
    return `still ${manifest.stage}`;
  }
  const ready = manifest.stores.every((store) => {
    const row = status.find((item) => item.store === store);
    const internal = knownStatus(row?.internal);
    return (
      internal !== undefined &&
      launchKitAllowed(internal) &&
      isStoreConfirmedSource(row?.source ?? '')
    );
  });
  if (ready) {
    return undefined;
  }
  const listed = manifest.stores
    .map((store) => {
      const row = status.find((item) => item.store === store);
      return `${store}=${row?.internal ?? 'none'} (${row?.source ?? 'none'})`;
    })
    .join(', ');
  return `not approved by a store (${listed}). A rehearsal or local status cannot approve a Launch Kit`;
}

function knownStatus(value: string | undefined): InternalStatus | undefined {
  if (!value) {
    return undefined;
  }
  for (const status of INTERNAL_STATUSES) {
    if (status === value) {
      return status;
    }
  }
  return undefined;
}

export { missingIdentity };
