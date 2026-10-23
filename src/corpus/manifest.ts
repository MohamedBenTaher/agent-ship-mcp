import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const CORPUS_SCHEMA = 'agentship.corpus.v1';
export const CORPUS_BAR = { recall: 0.8, falseBlockers: 0 } as const;

export type CorpusOutcome = 'accepted' | 'rejected';
export type CorpusFramework = 'react-native' | 'flutter';

export type CorpusBaseline = { tool: string; detectedBlockerIds: string[]; note?: string };

export type CorpusEntry = {
  id: string;
  kind: 'fixture' | 'app';
  fixture?: string;
  appPath?: string;
  framework: CorpusFramework;
  outcome: CorpusOutcome;
  documentedCauses: string[];
  expectedBlockerIds: string[];
  source?: { recordedAt?: string; provenance?: string; licenseNote?: string };
  baseline?: CorpusBaseline | null;
};

export type CorpusManifest = { schema: typeof CORPUS_SCHEMA; entries: CorpusEntry[] };

export type CorpusObservation = {
  entryId: string;
  actualBlockerIds: string[];
  actualWarningIds: string[];
  crashed: boolean;
  error?: string;
  durationMs: number;
};

export type CorpusScore = {
  entryId: string;
  framework: CorpusFramework;
  outcome: CorpusOutcome;
  recall: number;
  matchedBlockerIds: string[];
  missedBlockerIds: string[];
  falseBlockerIds: string[];
  crashed: boolean;
  baseline: { tool: string; matched: number; expected: number } | null;
  passed: boolean;
  error?: string;
};

export function loadCorpus(file: string, fixturesRoot: string): CorpusManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`corpus: ${file} is not readable JSON (${String(error)})`);
  }
  return validateCorpus(parsed, fixturesRoot);
}

export function validateCorpus(value: unknown, fixturesRoot: string): CorpusManifest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('corpus: the manifest must be a JSON object');
  }
  const record = value as Record<string, unknown>;
  if (record.schema !== CORPUS_SCHEMA) {
    throw new Error(`corpus: schema must be "${CORPUS_SCHEMA}"`);
  }
  if (!Array.isArray(record.entries) || record.entries.length === 0) {
    throw new Error('corpus: entries must be a non-empty array');
  }
  const seen = new Set<string>();
  const entries = record.entries.map((item, index) =>
    validateEntry(item, index, fixturesRoot, seen),
  );
  return { schema: CORPUS_SCHEMA, entries };
}

function validateEntry(
  value: unknown,
  index: number,
  fixturesRoot: string,
  seen: Set<string>,
): CorpusEntry {
  const at = `corpus.entries[${index}]`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${at} must be an object`);
  }
  const entry = value as Record<string, unknown>;
  const id = stringField(entry.id, `${at}.id`);
  if (seen.has(id)) {
    throw new Error(`${at}.id "${id}" is duplicated`);
  }
  seen.add(id);
  const kind = entry.kind === 'fixture' || entry.kind === 'app' ? entry.kind : undefined;
  if (!kind) {
    throw new Error(`${at}.kind must be "fixture" or "app"`);
  }
  const framework =
    entry.framework === 'react-native' || entry.framework === 'flutter'
      ? entry.framework
      : undefined;
  if (!framework) {
    throw new Error(`${at}.framework must be "react-native" or "flutter"`);
  }
  const outcome =
    entry.outcome === 'accepted' || entry.outcome === 'rejected' ? entry.outcome : undefined;
  if (!outcome) {
    throw new Error(`${at}.outcome must be "accepted" or "rejected"`);
  }
  const documentedCauses = stringArray(entry.documentedCauses, `${at}.documentedCauses`);
  if (outcome === 'rejected' && documentedCauses.length === 0) {
    throw new Error(`${at}: a rejected entry needs at least one documented cause`);
  }
  if (outcome === 'accepted' && documentedCauses.length > 0) {
    throw new Error(`${at}: an accepted entry must not document rejection causes`);
  }
  const expectedBlockerIds = stringArray(entry.expectedBlockerIds, `${at}.expectedBlockerIds`);
  if (outcome === 'rejected' && expectedBlockerIds.length === 0) {
    throw new Error(`${at}: a rejected entry needs expectedBlockerIds`);
  }
  if (kind === 'fixture') {
    const fixture = stringField(entry.fixture, `${at}.fixture`);
    if (!existsSync(path.join(fixturesRoot, fixture))) {
      throw new Error(`${at}.fixture "${fixture}" does not exist under ${fixturesRoot}`);
    }
  } else {
    const appPath = stringField(entry.appPath, `${at}.appPath`);
    if (!existsSync(appPath)) {
      throw new Error(`${at}.appPath "${appPath}" does not exist`);
    }
    const source = entry.source as { recordedAt?: unknown; provenance?: unknown } | undefined;
    if (
      !source ||
      typeof source.recordedAt !== 'string' ||
      Number.isNaN(Date.parse(source.recordedAt))
    ) {
      throw new Error(`${at}: an app entry needs source.recordedAt as an ISO date`);
    }
    if (typeof source.provenance !== 'string' || source.provenance.trim() === '') {
      throw new Error(`${at}: an app entry needs source.provenance`);
    }
  }
  return {
    id,
    kind,
    fixture: kind === 'fixture' ? (entry.fixture as string) : undefined,
    appPath: kind === 'app' ? (entry.appPath as string) : undefined,
    framework,
    outcome,
    documentedCauses,
    expectedBlockerIds,
    source: entry.source as CorpusEntry['source'],
    baseline: validateBaseline(entry.baseline, `${at}.baseline`),
  };
}

function validateBaseline(value: unknown, at: string): CorpusBaseline | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${at} must be an object or null`);
  }
  const baseline = value as Record<string, unknown>;
  return {
    tool: stringField(baseline.tool, `${at}.tool`),
    detectedBlockerIds: stringArray(baseline.detectedBlockerIds, `${at}.detectedBlockerIds`),
    ...(baseline.note === undefined ? {} : { note: String(baseline.note) }),
  };
}

export function scoreEntry(entry: CorpusEntry, observation: CorpusObservation): CorpusScore {
  const expected = new Set(entry.expectedBlockerIds);
  const matched = observation.actualBlockerIds.filter((id) => expected.has(id));
  const missed = entry.expectedBlockerIds.filter(
    (id) => !observation.actualBlockerIds.includes(id),
  );
  const falseBlockers = observation.actualBlockerIds.filter((id) => !expected.has(id));
  const recall =
    entry.expectedBlockerIds.length === 0 ? 1 : matched.length / entry.expectedBlockerIds.length;
  return {
    entryId: entry.id,
    framework: entry.framework,
    outcome: entry.outcome,
    recall,
    matchedBlockerIds: matched,
    missedBlockerIds: missed,
    falseBlockerIds: falseBlockers,
    crashed: observation.crashed,
    baseline: entry.baseline
      ? {
          tool: entry.baseline.tool,
          matched: entry.baseline.detectedBlockerIds.filter((id) => expected.has(id)).length,
          expected: entry.expectedBlockerIds.length,
        }
      : null,
    passed:
      !observation.crashed &&
      recall >= CORPUS_BAR.recall &&
      falseBlockers.length === CORPUS_BAR.falseBlockers,
    error: observation.error,
  };
}

export function summarize(scores: CorpusScore[]): {
  entries: number;
  passed: number;
  failed: number;
  meanRecall: number;
  falseBlockers: number;
  crashes: number;
} {
  const falseBlockers = scores.reduce((sum, score) => sum + score.falseBlockerIds.length, 0);
  const crashes = scores.filter((score) => score.crashed).length;
  const meanRecall =
    scores.length === 0 ? 0 : scores.reduce((sum, score) => sum + score.recall, 0) / scores.length;
  return {
    entries: scores.length,
    passed: scores.filter((score) => score.passed).length,
    failed: scores.filter((score) => !score.passed).length,
    meanRecall,
    falseBlockers,
    crashes,
  };
}

export function renderMarkdown(scores: CorpusScore[]): string {
  const lines = [
    '| Entry | Framework | Outcome | Recall | Missed blockers | False blockers | Baseline | Passed |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const score of scores) {
    const baseline = score.baseline
      ? `${score.baseline.matched}/${score.baseline.expected} (${score.baseline.tool})`
      : 'not recorded';
    lines.push(
      `| ${score.entryId} | ${score.framework} | ${score.outcome} | ${(score.recall * 100).toFixed(0)}% | ${score.missedBlockerIds.join(', ') || '—'} | ${score.falseBlockerIds.join(', ') || '—'} | ${baseline} | ${score.passed ? 'yes' : 'no'} |`,
    );
  }
  const summary = summarize(scores);
  lines.push(
    '',
    `Summary: ${summary.passed}/${summary.entries} passed, mean recall ${(summary.meanRecall * 100).toFixed(0)}%, false blockers ${summary.falseBlockers}, crashes ${summary.crashes}.`,
  );
  return lines.join('\n');
}

function stringField(value: unknown, at: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${at} must be a non-empty string`);
  }
  return value;
}

function stringArray(value: unknown, at: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || item.trim() === '')
  ) {
    throw new Error(`${at} must be an array of non-empty strings`);
  }
  return value as string[];
}
