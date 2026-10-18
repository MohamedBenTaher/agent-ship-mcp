import { chmodSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function agentshipHome(): string {
  const configured = process.env.AGENTSHIP_HOME;
  const dir = configured ? path.resolve(configured) : path.join(os.homedir(), '.agentship');
  mkdirSync(dir, { recursive: true });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Windows and some sandboxes ignore POSIX modes. The directory still exists.
  }
  return dir;
}

export function dbPath(): string {
  return path.join(agentshipHome(), 'agentship.sqlite');
}

export function workDir(projectKey: string): string {
  const dir = path.join(agentshipHome(), 'work', projectKey);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function packetDir(packetId: string): string {
  const dir = path.join(agentshipHome(), 'packets', packetId);
  mkdirSync(dir, { recursive: true });
  return dir;
}
