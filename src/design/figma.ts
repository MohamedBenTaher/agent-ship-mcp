import type { DesignTokens } from '../domain.js';
import { colorToHex, dtcgToPartialTokens, type PartialTokensFile } from './dtcg.js';

export type FigmaFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Fetch local variables from the Figma REST API. Token comes from FIGMA_ACCESS_TOKEN. */
export async function fetchFigmaVariables(
  fileKey: string,
  token: string,
  fetchFn: FigmaFetch = fetch as unknown as FigmaFetch,
): Promise<unknown> {
  const response = await fetchFn(
    `https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}/variables/local`,
    { headers: { 'X-Figma-Token': token } },
  );
  if (!response.ok) {
    throw new Error(
      `Figma API variables request failed with status ${response.status}. Check the file key and FIGMA_ACCESS_TOKEN scope.`,
    );
  }
  return response.json();
}

type FigmaVariable = {
  name?: unknown;
  resolvedType?: unknown;
  valuesByMode?: Record<string, { type?: unknown; value?: unknown }>;
};

/**
 * Figma REST variables/local payload → plain nested token object, then through
 * the same DTCG mapping used for file imports. Variable names use slashes
 * (color/background), the first mode wins.
 */
export function figmaVariablesToTokens(payload: unknown): {
  tokens: PartialTokensFile;
  warnings: string[];
} {
  const meta = (payload as { meta?: Record<string, unknown> } | null)?.meta;
  const variables = (meta?.variables ?? {}) as Record<string, FigmaVariable>;
  const nested: Record<string, unknown> = {};
  const warnings: string[] = [];
  for (const variable of Object.values(variables)) {
    const name = typeof variable?.name === 'string' ? variable.name : '';
    if (!name) {
      continue;
    }
    const modes = variable.valuesByMode ?? {};
    const first = Object.values(modes)[0];
    if (!first || first.type === 'VARIABLE_ALIAS') {
      warnings.push(`${name}: variable alias values are not resolved, skipped`);
      continue;
    }
    const parts = name.split('/').filter(Boolean);
    let cursor: Record<string, unknown> = nested;
    for (const part of parts.slice(0, -1)) {
      const key = part.toLowerCase();
      cursor[key] = (cursor[key] as Record<string, unknown> | undefined) ?? {};
      cursor = cursor[key] as Record<string, unknown>;
    }
    const leafValue =
      first.value && typeof first.value === 'object'
        ? (colorToHex(first.value) ?? first.value)
        : first.value;
    cursor[parts.at(-1)?.toLowerCase() ?? ''] = leafValue;
  }
  const mapped = dtcgToPartialTokens(nested);
  return { tokens: mapped.tokens, warnings: [...warnings, ...mapped.warnings] };
}

type FigmaVariablePayload = {
  variableCollections?: Array<Record<string, unknown>>;
  variableModes?: Array<Record<string, unknown>>;
  variables: Array<Record<string, unknown>>;
};

function relativeToRoot(root: string, file: string): string {
  if (!file.startsWith('/')) {
    return file;
  }
  const relative = file.slice(root.length).replace(/^\//, '');
  return relative.startsWith('..') ? (file.split('/').at(-1) ?? file) : relative;
}

function hexToRgb(hex: string): { r: number; g: number; b: number; a: number } {
  const digits = hex.replace('#', '').slice(0, 6);
  const channel = (offset: number): number =>
    Math.round((Number.parseInt(digits.slice(offset, offset + 2), 16) / 255) * 1000) / 1000;
  return { r: channel(0), g: channel(2), b: channel(4), a: 1 };
}

const WEIGHT_NAMES: Record<number, string> = {
  100: 'thin',
  200: 'extralight',
  300: 'light',
  400: 'regular',
  500: 'medium',
  600: 'semibold',
  700: 'bold',
  800: 'extrabold',
  900: 'black',
};

type VarSpec = { name: string; resolvedType: 'COLOR' | 'STRING' | 'FLOAT'; value: unknown };

function variableSpecs(tokens: DesignTokens, projectRoot: string): VarSpec[] {
  const specs: VarSpec[] = (Object.entries(tokens.color) as Array<[string, string]>).map(
    ([name, hex]) => ({
      name: `color/${name}`,
      resolvedType: 'COLOR' as const,
      value: hexToRgb(hex),
    }),
  );
  specs.push({ name: 'font/family', resolvedType: 'STRING', value: tokens.font.family });
  for (const file of tokens.font.files) {
    specs.push({
      name: `font/file/${WEIGHT_NAMES[file.weight] ?? `w${file.weight}`}`,
      resolvedType: 'STRING',
      value: relativeToRoot(projectRoot, file.path),
    });
  }
  specs.push({ name: 'spacing/base', resolvedType: 'FLOAT', value: tokens.spacing });
  specs.push({ name: 'radius/base', resolvedType: 'FLOAT', value: tokens.radius });
  return specs;
}

type ExistingFigma = {
  collectionId?: string;
  modeId?: string;
  variableIdsByName: Map<string, string>;
};

function readExisting(payload: unknown): ExistingFigma {
  const meta = (payload as { meta?: Record<string, unknown> } | null)?.meta;
  const collections = (meta?.variableCollections ?? {}) as Record<
    string,
    { name?: unknown; defaultModeId?: unknown }
  >;
  const variables = (meta?.variables ?? {}) as Record<
    string,
    { name?: unknown; variableCollectionId?: unknown }
  >;
  const entry = Object.entries(collections).find(
    ([, collection]) =>
      typeof collection?.name === 'string' && collection.name.toLowerCase() === 'agentship',
  );
  if (!entry) {
    return { variableIdsByName: new Map() };
  }
  const [collectionId, collection] = entry;
  const modeId =
    typeof collection.defaultModeId === 'string' ? collection.defaultModeId : undefined;
  const variableIdsByName = new Map<string, string>();
  for (const [id, variable] of Object.entries(variables)) {
    if (variable?.variableCollectionId === collectionId && typeof variable.name === 'string') {
      variableIdsByName.set(variable.name.toLowerCase(), id);
    }
  }
  return { collectionId, modeId, variableIdsByName };
}

/** Pure payload builder for POST /v1/files/{key}/variables (create or update). */
export function buildFigmaPushPayload(
  tokens: DesignTokens,
  projectRoot: string,
  existingPayload: unknown,
): {
  body: FigmaVariablePayload;
  collectionId: string;
  modeId: string;
  created: string[];
  updated: string[];
} {
  const existing = readExisting(existingPayload);
  const collectionClientId = '9001:1';
  const modeClientId = '9001:2';
  const collectionId = existing.collectionId ?? collectionClientId;
  const modeId = existing.modeId ?? modeClientId;
  let counter = 10;
  const created: string[] = [];
  const updated: string[] = [];
  const variables = variableSpecs(tokens, projectRoot).map((spec) => {
    const existingId = existing.variableIdsByName.get(spec.name.toLowerCase());
    if (existingId) {
      updated.push(spec.name);
      return {
        action: 'UPDATE',
        id: existingId,
        name: spec.name,
        variableCollectionId: collectionId,
        resolvedType: spec.resolvedType,
        valuesByMode: { [modeId]: { action: 'UPDATE', value: spec.value } },
      };
    }
    created.push(spec.name);
    counter += 1;
    return {
      action: 'CREATE',
      id: `9001:${counter}`,
      name: spec.name,
      variableCollectionId: collectionId,
      resolvedType: spec.resolvedType,
      valuesByMode: { [modeId]: { action: 'CREATE', value: spec.value } },
    };
  });
  const body: FigmaVariablePayload = { variables };
  if (!existing.collectionId) {
    body.variableCollections = [
      {
        action: 'CREATE',
        id: collectionClientId,
        name: 'AgentShip',
        initialModeId: modeClientId,
        defaultModeId: modeClientId,
      },
    ];
    body.variableModes = [
      {
        action: 'CREATE',
        variableCollectionId: collectionClientId,
        modeId: modeClientId,
        name: 'Default',
      },
    ];
  }
  return { body, collectionId, modeId, created, updated };
}

/**
 * Push tokens into a Figma file's "AgentShip" variable collection: creates the
 * collection and missing variables, updates existing ones by name. Variable
 * writes on the Figma REST API may require an Enterprise plan and a token with
 * file-variables write access; failures surface the API status and message.
 */
export async function pushFigmaTokens(input: {
  fileKey: string;
  token: string;
  tokens: DesignTokens;
  projectRoot: string;
  fetchFn?: FigmaFetch;
}): Promise<{ fileKey: string; collectionId: string; created: string[]; updated: string[] }> {
  const fetchFn = input.fetchFn ?? (fetch as unknown as FigmaFetch);
  const existing = await fetchFigmaVariables(input.fileKey, input.token, fetchFn);
  const built = buildFigmaPushPayload(input.tokens, input.projectRoot, existing);
  const response = await fetchFn(
    `https://api.figma.com/v1/files/${encodeURIComponent(input.fileKey)}/variables`,
    {
      method: 'POST',
      headers: { 'X-Figma-Token': input.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(built.body),
    },
  );
  if (!response.ok) {
    let detail = '';
    try {
      const body = (await response.json()) as { err?: unknown; message?: unknown };
      const text =
        typeof body?.err === 'string'
          ? body.err
          : typeof body?.message === 'string'
            ? body.message
            : '';
      detail = text ? `: ${text.slice(0, 200)}` : '';
    } catch {
      detail = '';
    }
    throw new Error(
      `Figma variables write failed with status ${response.status}${detail}. Variable writes may require an Enterprise plan and a token with file-variables write access; file-based export (format=figma) still works.`,
    );
  }
  return {
    fileKey: input.fileKey,
    collectionId: built.collectionId,
    created: built.created,
    updated: built.updated,
  };
}
