import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CORPUS_BAR,
  loadCorpus,
  renderMarkdown,
  scoreEntry,
  summarize,
  validateCorpus,
} from '../src/corpus/manifest.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesRoot = path.join(repoRoot, 'fixtures');
const manifestFile = path.join(fixturesRoot, 'corpus', 'corpus.json');

describe('corpus manifest', () => {
  it('loads the fixture corpus with unique, runnable entries', () => {
    const manifest = loadCorpus(manifestFile, fixturesRoot);
    assert.ok(manifest.entries.length >= 4);
    const ids = manifest.entries.map((entry) => entry.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(manifest.entries.some((entry) => entry.outcome === 'accepted'));
    assert.ok(manifest.entries.some((entry) => entry.outcome === 'rejected'));
  });

  it('rejects malformed manifests with readable errors', () => {
    const base = {
      schema: 'agentship.corpus.v1',
      entries: [
        {
          id: 'ok',
          kind: 'fixture',
          fixture: 'react-native-basic',
          framework: 'react-native',
          outcome: 'accepted',
          documentedCauses: [],
          expectedBlockerIds: [],
        },
      ],
    };
    assert.throws(
      () => validateCorpus({ ...base, schema: 'nope' }, fixturesRoot),
      /schema must be/,
    );
    assert.throws(
      () =>
        validateCorpus(
          {
            schema: 'agentship.corpus.v1',
            entries: [{ ...base.entries[0], outcome: 'rejected', documentedCauses: [] }],
          },
          fixturesRoot,
        ),
      /needs at least one documented cause/,
    );
    assert.throws(
      () =>
        validateCorpus(
          {
            schema: 'agentship.corpus.v1',
            entries: [
              { ...base.entries[0], id: 'dup' },
              { ...base.entries[0], id: 'dup' },
            ],
          },
          fixturesRoot,
        ),
      /duplicated/,
    );
    assert.throws(
      () =>
        validateCorpus(
          {
            schema: 'agentship.corpus.v1',
            entries: [{ ...base.entries[0], fixture: 'no-such-fixture' }],
          },
          fixturesRoot,
        ),
      /does not exist/,
    );
  });

  it('scores recall, false blockers, crashes, and the baseline', () => {
    const entry = {
      id: 'scored',
      kind: 'fixture' as const,
      fixture: 'react-native-basic',
      framework: 'react-native' as const,
      outcome: 'rejected' as const,
      documentedCauses: ['one', 'two'],
      expectedBlockerIds: ['a', 'b'],
      baseline: { tool: 'baseline-pack', detectedBlockerIds: ['a'] },
    };
    const score = scoreEntry(entry, {
      entryId: 'scored',
      actualBlockerIds: ['a', 'unexpected'],
      actualWarningIds: ['w'],
      crashed: false,
      durationMs: 1,
    });
    assert.equal(score.recall, 0.5);
    assert.deepEqual(score.missedBlockerIds, ['b']);
    assert.deepEqual(score.falseBlockerIds, ['unexpected']);
    assert.equal(score.baseline?.matched, 1);
    assert.equal(score.passed, false);
    const summary = summarize([score]);
    assert.equal(summary.passed, 0);
    assert.match(renderMarkdown([score]), /\| Entry \|/);
    assert.equal(CORPUS_BAR.recall, 0.8);
  });
});
