import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  dtcgToPartialTokens,
  tokensToAgentshipFile,
  tokensToDesignTokens,
} from '../src/design/dtcg.js';
import {
  buildFigmaPushPayload,
  figmaVariablesToTokens,
  pushFigmaTokens,
} from '../src/design/figma.js';
import { defaultTokens } from '../src/design/tokens.js';
import {
  detectProject,
  runExportDesignTokens,
  runExportVariantBoard,
  runImportDesignTokens,
  runPushDesignTokensToFigma,
  runRenderScreenshots,
} from '../src/pipeline.js';
import { cleanup, stageFixture, useHome, writeCapture } from './helpers.js';

const ROOT = '/project';

function sampleTokens() {
  const tokens = defaultTokens();
  tokens.color = {
    background: '#ecead8',
    surface: '#faf9f0',
    text: '#22221e',
    primary: '#ef6a32',
    secondary: '#5c5b52',
    accent: '#f5c842',
  };
  tokens.font = {
    family: 'Instrument Sans',
    files: [
      {
        weight: 400,
        path: `${ROOT}/assets/fonts/InstrumentSans-Regular.ttf`,
        sha256: 'a'.repeat(64),
      },
      { weight: 700, path: `${ROOT}/assets/fonts/InstrumentSans-Bold.ttf`, sha256: 'b'.repeat(64) },
    ],
    bundledFallback: false,
  };
  tokens.spacing = 8;
  tokens.radius = 18;
  return tokens;
}

describe('design token bridges', () => {
  it('round-trips AgentShip tokens through DTCG', () => {
    const tokens = sampleTokens();
    const dtcg = tokensToDesignTokens(tokens, ROOT, 'dtcg');
    const back = dtcgToPartialTokens(dtcg);
    assert.deepEqual(back.tokens.color, tokens.color);
    assert.equal(back.tokens.font?.family, 'Instrument Sans');
    assert.deepEqual(back.tokens.font?.files, [
      { weight: 400, path: 'assets/fonts/InstrumentSans-Regular.ttf' },
      { weight: 700, path: 'assets/fonts/InstrumentSans-Bold.ttf' },
    ]);
    assert.equal(back.tokens.spacing, 8);
    assert.equal(back.tokens.radius, 18);
  });

  it('exports Figma Tokens shape and imports it back', () => {
    const tokens = sampleTokens();
    const figma = tokensToDesignTokens(tokens, ROOT, 'figma') as {
      color: { primary: { value: string; type: string } };
    };
    assert.equal(figma.color.primary.value, '#ef6a32');
    assert.equal(figma.color.primary.type, 'color');
    const back = dtcgToPartialTokens(figma);
    assert.equal(back.tokens.color?.primary, '#ef6a32');
    assert.equal(tokensToAgentshipFile(tokens, ROOT).font?.family, 'Instrument Sans');
  });

  it('maps Figma REST variables (color objects, slash names)', () => {
    const payload = {
      meta: {
        variables: {
          v1: {
            name: 'color/background',
            resolvedType: 'COLOR',
            valuesByMode: { m1: { type: 'COLOR', value: { r: 0.925, g: 0.918, b: 0.847, a: 1 } } },
          },
          v2: {
            name: 'color/primary',
            resolvedType: 'COLOR',
            valuesByMode: { m1: { type: 'COLOR', value: { r: 0.937, g: 0.416, b: 0.196, a: 1 } } },
          },
          v3: {
            name: 'spacing/base',
            resolvedType: 'FLOAT',
            valuesByMode: { m1: { type: 'FLOAT', value: 12 } },
          },
        },
      },
    };
    const mapped = figmaVariablesToTokens(payload);
    assert.equal(mapped.tokens.color?.background, '#ecead8');
    assert.equal(mapped.tokens.color?.primary, '#ef6a32');
    assert.equal(mapped.tokens.spacing, 12);
  });
});

describe('design token pipeline', () => {
  let home = '';
  const dirs: string[] = [];

  beforeEach(async () => {
    home = await useHome();
    dirs.push(home);
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('exports DTCG then imports it back into agentship.tokens.json', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    await detectProject(root);
    const exported = await runExportDesignTokens({ projectRoot: root, format: 'dtcg' });
    assert.equal(existsSync(exported.path), true);
    const dtcg = JSON.parse(readFileSync(exported.path, 'utf8')) as {
      color: { primary: { $value: string } };
    };
    dtcg.color.primary.$value = '#123456';
    const { writeFileSync } = await import('node:fs');
    writeFileSync(exported.path, JSON.stringify(dtcg));

    const imported = await runImportDesignTokens({ projectRoot: root, sourcePath: exported.path });
    assert.equal(imported.tokens.color.primary, '#123456');
    const written = JSON.parse(readFileSync(path.join(root, 'agentship.tokens.json'), 'utf8')) as {
      color?: { primary?: string };
    };
    assert.equal(written.color?.primary, '#123456');
  });

  it('exports a variant board package from rendered creatives', async () => {
    const root = await stageFixture('react-native-basic');
    dirs.push(root);
    const captures = await mkdtemp(path.join(tmpdir(), 'captures-board-'));
    dirs.push(captures);
    await writeCapture(path.join(captures, 'one.png'), 900, 1600);
    await detectProject(root);
    await runRenderScreenshots({
      projectRoot: root,
      stores: ['apple'],
      captures: [{ id: 'one', path: path.join(captures, 'one.png'), locale: 'en-US' }],
      captions: [
        {
          captureId: 'one',
          locale: 'en-US',
          headline: 'Split bills, *not* friendships',
          subhead: 'See who owes what',
        },
      ],
    });
    const board = await runExportVariantBoard({ projectRoot: root });
    assert.equal(board.frames, 4);
    assert.equal(existsSync(board.boardHtmlPath), true);
    assert.match(readFileSync(board.boardHtmlPath, 'utf8'), /variant-b\.png/);
    const manifest = JSON.parse(readFileSync(board.boardPath, 'utf8')) as {
      frames: Array<{ file: string; variant: string; pickCall: { tool: string } }>;
    };
    assert.deepEqual(manifest.frames.map((frame) => frame.variant).sort(), ['a', 'a', 'b', 'b']);
    for (const frame of manifest.frames) {
      assert.equal(existsSync(path.join(board.dir, frame.file)), true);
      assert.equal(frame.pickCall.tool, 'record_creative_pick');
    }
  });
});

describe('Figma variables push', () => {
  const existingPayload = {
    meta: {
      variableCollections: {
        '55:1': { name: 'AgentShip', defaultModeId: '55:2' },
      },
      variables: {
        '55:9': { name: 'color/primary', variableCollectionId: '55:1' },
      },
    },
  };

  it('creates the collection and variables when none exist', () => {
    const built = buildFigmaPushPayload(sampleTokens(), ROOT, { meta: { variables: {} } });
    assert.equal(built.collectionId, '9001:1');
    assert.equal(built.body.variableCollections?.length, 1);
    assert.equal(built.body.variableModes?.length, 1);
    assert.equal(built.created.length, 11);
    assert.equal(built.updated.length, 0);
    const primary = built.body.variables.find((v) => v.name === 'color/primary') as {
      valuesByMode: Record<string, { value: { r: number; g: number; b: number; a: number } }>;
    };
    const value = Object.values(primary.valuesByMode)[0]?.value;
    assert.ok(Math.abs((value?.r ?? 0) - 0.937) < 0.01);
    assert.equal(value?.a, 1);
  });

  it('updates existing variables by name without recreating the collection', () => {
    const built = buildFigmaPushPayload(sampleTokens(), ROOT, existingPayload);
    assert.equal(built.collectionId, '55:1');
    assert.equal(built.modeId, '55:2');
    assert.equal(built.body.variableCollections, undefined);
    assert.deepEqual(built.updated, ['color/primary']);
    const primary = built.body.variables.find((v) => v.name === 'color/primary') as {
      action: string;
      id: string;
    };
    assert.equal(primary.action, 'UPDATE');
    assert.equal(primary.id, '55:9');
  });

  it('posts the built payload through the injected fetcher', async () => {
    const calls: string[] = [];
    let postedBody: unknown;
    const result = await pushFigmaTokens({
      fileKey: 'file123',
      token: 'secret-token',
      tokens: sampleTokens(),
      projectRoot: ROOT,
      fetchFn: async (url, init) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (init?.method === 'POST') {
          postedBody = JSON.parse(init.body ?? '{}');
          return { ok: true, status: 200, json: async () => ({}) };
        }
        return { ok: true, status: 200, json: async () => existingPayload };
      },
    });
    assert.deepEqual(result.updated, ['color/primary']);
    assert.equal(result.created.length, 10);
    assert.match(calls[1] ?? '', /POST .*\/files\/file123\/variables$/);
    const body = postedBody as { variables: Array<{ name: string }> };
    assert.equal(body.variables.length, 11);
  });

  it('pipeline refuses to push without FIGMA_ACCESS_TOKEN', async () => {
    const root = await stageFixture('react-native-basic');
    await detectProject(root);
    const previous = process.env.FIGMA_ACCESS_TOKEN;
    delete process.env.FIGMA_ACCESS_TOKEN;
    try {
      await assert.rejects(
        runPushDesignTokensToFigma({ projectRoot: root, figmaFileKey: 'file123' }),
        /FIGMA_ACCESS_TOKEN is not set/,
      );
    } finally {
      await cleanup(root);
      if (previous !== undefined) {
        process.env.FIGMA_ACCESS_TOKEN = previous;
      }
    }
  });
});
