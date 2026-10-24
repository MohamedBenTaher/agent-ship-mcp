import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

export async function stageFixture(name: string): Promise<string> {
  const dest = await mkdtemp(path.join(tmpdir(), `agentship-${name}-`));
  await cp(path.join(fixtures, name), dest, { recursive: true });
  await mkdir(path.join(dest, 'assets'), { recursive: true });
  await sharp({
    create: { width: 128, height: 128, channels: 4, background: { r: 16, g: 32, b: 48, alpha: 1 } },
  })
    .png()
    .toFile(path.join(dest, 'assets', 'icon.png'));
  await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 18, g: 52, b: 86, alpha: 1 } },
  })
    .png()
    .toFile(path.join(dest, 'assets', 'splash.png'));
  await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: { r: 242, g: 193, b: 78, alpha: 1 },
    },
  })
    .png()
    .toFile(path.join(dest, 'assets', 'play-icon.png'));
  return dest;
}

export async function writeCapture(file: string, width: number, height: number): Promise<void> {
  await sharp({
    create: { width, height, channels: 4, background: { r: 80, g: 120, b: 160, alpha: 1 } },
  })
    .png()
    .toFile(file);
}

export function useProjectConfig(root: string, extra: Record<string, unknown>): void {
  const file = path.join(root, 'agentship.project.json');
  let current: Record<string, unknown> = {};
  if (existsSync(file)) {
    current = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  }
  writeFileSync(file, `${JSON.stringify({ ...current, ...extra }, null, 2)}\n`);
}

export async function useHome(): Promise<string> {
  const home = await mkdtemp(path.join(tmpdir(), 'agentship-home-'));
  process.env.AGENTSHIP_HOME = home;
  delete process.env.AGENTSHIP_MOCK_STATES;
  delete process.env.AGENTSHIP_RECORDED_STATES;
  delete process.env.AGENTSHIP_STORE_FIXTURES;
  delete process.env.AGENTSHIP_ALLOW_LIVE_READ;
  delete process.env.AGENTSHIP_ALLOW_LIVE_WRITE;
  delete process.env.AGENTSHIP_APPLE_KEY_ID;
  delete process.env.AGENTSHIP_APPLE_ISSUER_ID;
  delete process.env.AGENTSHIP_APPLE_KEY_PATH;
  delete process.env.AGENTSHIP_PLAY_SERVICE_ACCOUNT_PATH;
  return home;
}

export async function cleanup(...dirs: string[]): Promise<void> {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
}
