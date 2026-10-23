import path from 'node:path';

/**
 * The project root a tool uses when the caller omits one.
 * An explicit AGENTSHIP_PROJECT_ROOT wins, otherwise the server's working directory.
 */
export function defaultProjectRoot(): string {
  const configured = process.env.AGENTSHIP_PROJECT_ROOT?.trim();
  return path.resolve(configured && configured.length > 0 ? configured : process.cwd());
}

export function resolveProjectRoot(value?: string): string {
  const trimmed = value?.trim();
  return path.resolve(trimmed && trimmed.length > 0 ? trimmed : defaultProjectRoot());
}
