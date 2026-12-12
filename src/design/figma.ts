import { colorToHex, dtcgToPartialTokens, type PartialTokensFile } from './dtcg.js';

export type FigmaFetch = (
  url: string,
  init?: { headers?: Record<string, string> },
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
