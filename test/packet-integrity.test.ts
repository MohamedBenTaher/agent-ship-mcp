import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadPacket } from '../src/db.js';
import { PacketIntegrityError } from '../src/packet/integrity.js';
import { getPacket, runExportLaunchKit } from '../src/pipeline.js';
import { cleanup, useHome } from './helpers.js';
import { sealHarborPacket } from './seal-flow.js';

describe('packet integrity', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('stores packets owner-only', async () => {
    const sealed = await sealHarborPacket(dirs);
    assert.equal((await stat(sealed.dir)).mode & 0o777, 0o700);
    assert.equal((await stat(path.join(sealed.dir, 'manifest.json'))).mode & 0o777, 0o600);
    assert.equal((await stat(path.join(sealed.dir, 'play-data-safety.csv'))).mode & 0o777, 0o600);
  });

  it('refuses a tampered manifest on read, load, and export', async () => {
    const sealed = await sealHarborPacket(dirs);
    const manifestFile = path.join(sealed.dir, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Record<string, unknown>;
    manifest.submittable = false;
    await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    assert.throws(() => getPacket(sealed.packetId), PacketIntegrityError);
    assert.throws(() => loadPacket(sealed.packetId), PacketIntegrityError);
    await assert.rejects(() => runExportLaunchKit(sealed.packetId), PacketIntegrityError);
  });

  it('refuses to seal over an existing id with different content', async () => {
    const sealed = await sealHarborPacket(dirs);
    const manifestFile = path.join(sealed.dir, 'manifest.json');
    await writeFile(manifestFile, '{}\n');
    const { sealHarborPacket: again } = await import('./seal-flow.js');
    await assert.rejects(
      () => again(dirs),
      (error: unknown) =>
        error instanceof PacketIntegrityError && error.code === 'packet.not_immutable',
    );
  });
});
