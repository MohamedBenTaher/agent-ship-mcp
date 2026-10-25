import path from 'node:path';

/** Everything AgentShipMCP writes inside the app repo lives under agentship/. */
export function appAgentDir(root: string): string {
  return path.join(root, 'agentship');
}

/** Source screenshots captured from the app (the canonical capture folder). */
export function appScreensDir(root: string): string {
  return path.join(appAgentDir(root), 'appscreenshots');
}

/** Rendered store-sized assets, one PNG per slot and locale. */
export function appRenderedDir(root: string): string {
  return path.join(appScreensDir(root), 'rendered');
}

/** The app screen map that drives capture generation. */
export function screenMapFile(root: string): string {
  return path.join(appAgentDir(root), 'app-screen-map.json');
}

export function screenMapMarkdownFile(root: string): string {
  return path.join(appAgentDir(root), 'app-screen-map.md');
}
