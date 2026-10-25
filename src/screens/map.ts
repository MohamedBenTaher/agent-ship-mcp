import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { screenMapFile, screenMapMarkdownFile } from '../project/paths.js';

export const SCREEN_MAP_SCHEMA = 'agentship.screen-map.v1';

export type AppScreen = {
  id: string;
  name: string;
  features: string[];
  route?: string;
  /** Optional capture recipe; the flow generator turns this into steps. */
  steps?: Array<{
    action: 'tap' | 'input' | 'wait' | 'back' | 'scroll' | 'screenshot';
    value?: string;
  }>;
};

export type AppScreenMap = {
  schema: typeof SCREEN_MAP_SCHEMA;
  app: string;
  framework: 'react-native' | 'flutter';
  prompt?: string;
  source: 'prompt' | 'explicit';
  createdAt: string;
  screens: AppScreen[];
};

export function slug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned.length > 0 ? cleaned : 'screen';
}

export function buildScreenMap(input: {
  app: string;
  framework: 'react-native' | 'flutter';
  prompt?: string;
  screens?: Array<{
    id?: string;
    name: string;
    features?: string[];
    route?: string;
    steps?: AppScreen['steps'];
  }>;
}): AppScreenMap {
  if (input.screens && input.screens.length > 0) {
    return {
      schema: SCREEN_MAP_SCHEMA,
      app: input.app,
      framework: input.framework,
      prompt: input.prompt,
      source: 'explicit',
      createdAt: new Date().toISOString(),
      screens: input.screens.map((screen, index) => ({
        id: screen.id
          ? slug(screen.id)
          : `${String(index + 1).padStart(2, '0')}-${slug(screen.name)}`,
        name: screen.name,
        features: screen.features ?? [],
        ...(screen.route ? { route: screen.route } : {}),
        ...(screen.steps ? { steps: screen.steps } : {}),
      })),
    };
  }
  if (!input.prompt || input.prompt.trim() === '') {
    throw new Error('Provide screens or a prompt that describes the app main screens.');
  }
  const names = input.prompt
    .split(/[\n,;]|\bthen\b/i)
    .map((item) => item.replace(/^[-*\d.\s]+/, '').trim())
    .filter((item) => item.length > 0)
    .slice(0, 12);
  return {
    schema: SCREEN_MAP_SCHEMA,
    app: input.app,
    framework: input.framework,
    prompt: input.prompt,
    source: 'prompt',
    createdAt: new Date().toISOString(),
    screens: names.map((name, index) => ({
      id: `${String(index + 1).padStart(2, '0')}-${slug(name)}`,
      name,
      features: [],
    })),
  };
}

export function writeScreenMap(
  root: string,
  map: AppScreenMap,
): { jsonPath: string; markdownPath: string } {
  const jsonPath = screenMapFile(root);
  const markdownPath = screenMapMarkdownFile(root);
  mkdirSync(path.dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(map, null, 2)}\n`);
  writeFileSync(markdownPath, renderScreenMapMarkdown(map));
  return { jsonPath, markdownPath };
}

export function readScreenMap(root: string): AppScreenMap | undefined {
  const file = screenMapFile(root);
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as AppScreenMap;
    if (parsed.schema !== SCREEN_MAP_SCHEMA || !Array.isArray(parsed.screens)) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export function renderScreenMapMarkdown(map: AppScreenMap): string {
  const lines = [
    `# App screen map — ${map.app}`,
    '',
    `Framework: ${map.framework}`,
    `Source: ${map.source}${map.prompt ? ` — prompt: "${map.prompt}"` : ''}`,
    '',
    'Each row is one store screenshot. The capture flow takes one `takeScreenshot` per row.',
    '',
    '| # | Screen | Features | Route | Screenshot file |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const [index, screen] of map.screens.entries()) {
    lines.push(
      `| ${index + 1} | ${screen.name} | ${screen.features.join(', ') || '—'} | ${screen.route ?? '—'} | ${screen.id}.png |`,
    );
  }
  lines.push(
    '',
    'Edit this file (or `app-screen-map.json`) to add features, routes, or capture steps. `generate_capture_flow` reads it automatically.',
    '',
  );
  return lines.join('\n');
}
