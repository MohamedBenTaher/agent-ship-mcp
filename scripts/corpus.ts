import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type CorpusObservation,
  type CorpusScore,
  loadCorpus,
  renderMarkdown,
  scoreEntry,
  summarize,
} from '../src/corpus/manifest.js';
import {
  detectProject,
  runBuildMetadata,
  runPreflight,
  runRenderFeature,
  runRenderScreenshots,
  runSeal,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from '../test/helpers.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesRoot = path.join(repoRoot, 'fixtures');
const manifestFile = path.join(fixturesRoot, 'corpus', 'corpus.json');

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function unique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

async function observe(entry: {
  id: string;
  kind: 'fixture' | 'app';
  fixture?: string;
  appPath?: string;
}): Promise<CorpusObservation> {
  const startedAt = Date.now();
  const dirs: string[] = [];
  try {
    const home = await useHome();
    dirs.push(home);
    const root =
      entry.kind === 'fixture' ? await stageFixture(String(entry.fixture)) : String(entry.appPath);
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'agentship-corpus-captures-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await writeCapture(path.join(captures, 'two.png'), 900, 1600);
    const detected = await detectProject(root);
    const findings = [...detected.findings];
    if (detected.chosen) {
      await runRenderScreenshots({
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
      await runRenderFeature({
        projectRoot: root,
        locale: 'en-US',
        headline: 'Harbor',
        subhead: 'A shared shopping list',
      });
      await runBuildMetadata({
        projectRoot: root,
        locales: ['en-US'],
        stores: ['apple', 'google'],
      });
      const gate = await runPreflight({
        projectRoot: root,
        stores: ['apple', 'google'],
        locales: ['en-US'],
      });
      findings.push(...gate.findings);
      const sealed = await runSeal({
        projectRoot: root,
        stores: ['apple', 'google'],
        locales: ['en-US'],
        confirmCopy: true,
        confirmPrivacy: true,
        requiresLogin: false,
        reviewContact: { name: 'Ada', email: 'ada@example.com', phone: '+14155550100' },
        acknowledgeWarningIds: gate.findings
          .filter((item) => item.severity === 'warning')
          .map((item) => item.id),
      });
      findings.push(...sealed.findings);
    }
    return {
      entryId: entry.id,
      actualBlockerIds: unique(
        findings.filter((item) => item.severity === 'blocker').map((item) => item.id),
      ),
      actualWarningIds: unique(
        findings.filter((item) => item.severity === 'warning').map((item) => item.id),
      ),
      crashed: false,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      entryId: entry.id,
      actualBlockerIds: [],
      actualWarningIds: [],
      crashed: true,
      error: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await cleanup(...dirs);
  }
}

async function main(): Promise<void> {
  const manifest = loadCorpus(manifestFile, fixturesRoot);
  const entries = hasFlag('--fixtures-only')
    ? manifest.entries.filter((entry) => entry.kind === 'fixture')
    : manifest.entries;
  const scores: CorpusScore[] = [];
  for (const entry of entries) {
    const observation = await observe(entry);
    scores.push(scoreEntry(entry, observation));
  }
  const summary = summarize(scores);
  const report = {
    schema: 'agentship.corpus.report.v1',
    fixtureCorpus: hasFlag('--fixtures-only'),
    generatedAt: new Date().toISOString(),
    bar: { recall: 0.8, falseBlockers: 0 },
    summary,
    scores,
  };
  const jsonFile = path.join(repoRoot, 'corpus-report.json');
  await writeFile(jsonFile, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${renderMarkdown(scores)}\n`);
  process.stdout.write(`JSON report: ${jsonFile}\n`);
  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
