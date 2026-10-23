import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hashManifest, type PacketManifest, sha256 } from '../domain.js';
import { agentshipHome } from '../home.js';

export type PacketIntegrityCode = 'packet.hash_mismatch' | 'packet.not_immutable';

export class PacketIntegrityError extends Error {
  readonly code: PacketIntegrityCode;
  readonly packetId: string;

  constructor(code: PacketIntegrityCode, packetId: string, detail: string) {
    super(`${code}: packet ${packetId} ${detail}`);
    this.name = 'PacketIntegrityError';
    this.code = code;
    this.packetId = packetId;
  }
}

export function readDiskManifest(packetId: string): PacketManifest | undefined {
  const file = path.join(agentshipHome(), 'packets', packetId, 'manifest.json');
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as PacketManifest;
  } catch {
    throw new PacketIntegrityError(
      'packet.hash_mismatch',
      packetId,
      'has an unreadable manifest file',
    );
  }
}

export function assertManifestMatchesId(manifest: PacketManifest, source: 'record' | 'disk'): void {
  if (hashManifest(manifest) !== manifest.id) {
    throw new PacketIntegrityError(
      'packet.hash_mismatch',
      manifest.id,
      `has a ${source} manifest that does not match its id`,
    );
  }
}

export function assertPacketFilesMatchRecord(record: PacketManifest): void {
  const disk = readDiskManifest(record.id);
  if (!disk) {
    throw new PacketIntegrityError(
      'packet.hash_mismatch',
      record.id,
      'has no manifest file on disk',
    );
  }
  assertManifestMatchesId(disk, 'disk');
  if (hashManifest(disk) !== hashManifest(record)) {
    throw new PacketIntegrityError(
      'packet.hash_mismatch',
      record.id,
      'has a disk manifest that differs from the stored record',
    );
  }
}

export function assertAssetBytes(
  assetPath: string,
  expectedSha256: string,
  packetId: string,
): void {
  let bytes: Buffer;
  try {
    bytes = readFileSync(assetPath);
  } catch {
    throw new PacketIntegrityError(
      'packet.hash_mismatch',
      packetId,
      `is missing asset ${path.basename(assetPath)}`,
    );
  }
  if (sha256(bytes) !== expectedSha256) {
    throw new PacketIntegrityError(
      'packet.hash_mismatch',
      packetId,
      `has an asset that does not match its recorded hash (${path.basename(assetPath)})`,
    );
  }
}
