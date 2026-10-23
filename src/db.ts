import { chmodSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { hashManifest, type PacketManifest, type Project, type StatusSource } from './domain.js';
import { dbPath } from './home.js';
import {
  assertManifestMatchesId,
  assertPacketFilesMatchRecord,
  PacketIntegrityError,
} from './packet/integrity.js';

const SCHEMA = `
create table if not exists projects (
  project_key text primary key,
  framework text not null,
  display_name text not null,
  updated_at text not null,
  project_json text not null,
  work_json text not null default '{}'
);
create table if not exists packets (
  id text primary key,
  parent_id text,
  project_key text not null,
  schema_version text not null,
  snapshot_version text not null,
  manifest_json text not null,
  manifest_hash text not null,
  created_at text not null
);
create table if not exists findings (
  packet_id text not null,
  finding_id text not null,
  severity text not null,
  payload_json text not null,
  primary key (packet_id, finding_id)
);
create table if not exists attempts (
  idempotency_key text primary key,
  packet_id text not null,
  store text not null,
  dry_run integer not null,
  remote_ids_json text not null,
  request_hash text,
  response_hash text,
  status text not null,
  created_at text not null,
  updated_at text not null
);
create table if not exists status_events (
  id integer primary key,
  packet_id text not null,
  store text not null,
  internal_status text not null,
  raw_status text not null,
  payload_hash text not null,
  source text not null default 'local',
  created_at text not null
);
create table if not exists review_decisions (
  packet_id text not null,
  packet_hash text not null,
  decision text not null,
  recorded_at text not null,
  primary key (packet_id, packet_hash)
);
create table if not exists submit_steps (
  packet_id text not null,
  store text not null,
  operation text not null,
  resource_id text not null,
  detail_json text not null,
  created_at text not null,
  primary key (packet_id, store, operation)
);
`;

export function withDb<T>(fn: (db: DatabaseSync) => T): T {
  const file = dbPath();
  const db = new DatabaseSync(file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Mode bits are best-effort outside POSIX.
  }
  db.exec(SCHEMA);
  migrate(db);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function migrate(db: DatabaseSync): void {
  if (!projectColumnNames(db).has('work_json')) {
    db.exec("alter table projects add column work_json text not null default '{}'");
  }
  if (!statusColumnNames(db).has('source')) {
    db.exec("alter table status_events add column source text not null default 'local'");
  }
  if (!tableNameList(db).includes('work_items')) {
    return;
  }
  db.exec('begin');
  try {
    foldWorkItems(db);
    db.exec('drop table work_items');
    db.exec('commit');
  } catch (error) {
    db.exec('rollback');
    throw error;
  }
}

function foldWorkItems(db: DatabaseSync): void {
  const rows = db
    .prepare('select project_key, kind, payload_json, updated_at from work_items')
    .all() as Array<{
    project_key: string;
    kind: string;
    payload_json: string;
    updated_at: string;
  }>;
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = grouped.get(row.project_key) ?? [];
    list.push(row);
    grouped.set(row.project_key, list);
  }
  const select = db.prepare('select project_json, work_json from projects where project_key = ?');
  const insert = db.prepare(
    `insert into projects (project_key, framework, display_name, updated_at, project_json, work_json)
     values (?, ?, ?, ?, ?, ?)`,
  );
  const update = db.prepare(
    `update projects
     set framework = ?, display_name = ?, project_json = ?, work_json = ?
     where project_key = ?`,
  );
  const updateWork = db.prepare('update projects set work_json = ? where project_key = ?');
  for (const [key, items] of grouped) {
    const projectItem = items.find((item) => item.kind === 'project');
    const existing = select.get(key) as { project_json: string; work_json: string } | undefined;
    const work = existing ? parseWork(existing.work_json) : {};
    for (const item of items) {
      if (item.kind === 'project' || Object.hasOwn(work, item.kind)) {
        continue;
      }
      work[item.kind] = JSON.parse(item.payload_json) as unknown;
    }
    const workJson = JSON.stringify(work);
    const storedProject = existing ? parseProject(existing.project_json) : undefined;
    if (!existing) {
      const fromWork = projectItem ? parseProject(projectItem.payload_json) : undefined;
      insert.run(
        key,
        fromWork?.framework ?? 'unknown',
        fromWork?.identity.displayName ?? '',
        projectItem?.updated_at ?? new Date().toISOString(),
        projectItem?.payload_json ?? '{}',
        workJson,
      );
      continue;
    }
    if (!storedProject && projectItem) {
      const fromWork = parseProject(projectItem.payload_json);
      update.run(
        fromWork?.framework ?? 'unknown',
        fromWork?.identity.displayName ?? '',
        fromWork ? projectItem.payload_json : existing.project_json,
        workJson,
        key,
      );
      continue;
    }
    updateWork.run(workJson, key);
  }
}

function projectColumnNames(db: DatabaseSync): Set<string> {
  const rows = db.prepare('pragma table_info(projects)').all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

function statusColumnNames(db: DatabaseSync): Set<string> {
  const rows = db.prepare('pragma table_info(status_events)').all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

function tableNameList(db: DatabaseSync): string[] {
  const rows = db.prepare("select name from sqlite_master where type = 'table'").all() as Array<{
    name: string;
  }>;
  return rows.map((row) => row.name);
}

function parseWork(json: string): Record<string, unknown> {
  const parsed = JSON.parse(json) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  return parsed as Record<string, unknown>;
}

function parseProject(json: string): Project | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const project = parsed as Project;
  if (project.framework !== 'react-native' && project.framework !== 'flutter') {
    return undefined;
  }
  if (!project.identity || typeof project.identity.displayName !== 'string') {
    return undefined;
  }
  return project;
}

function readWork(db: DatabaseSync, projectKey: string): Record<string, unknown> {
  const row = db.prepare('select work_json from projects where project_key = ?').get(projectKey) as
    | { work_json: string }
    | undefined;
  if (!row) {
    return {};
  }
  return parseWork(row.work_json);
}

function ensureProjectRow(db: DatabaseSync, projectKey: string): void {
  db.prepare(
    `insert into projects (project_key, framework, display_name, updated_at, project_json, work_json)
     values (?, 'unknown', '', ?, '{}', '{}')
     on conflict(project_key) do nothing`,
  ).run(projectKey, new Date().toISOString());
}

export function saveProjectRecord(projectKey: string, project: Project): void {
  withDb((db) => {
    db.prepare(
      `insert into projects (project_key, framework, display_name, updated_at, project_json, work_json)
       values (?, ?, ?, ?, ?, '{}')
       on conflict(project_key) do update set
         framework = excluded.framework,
         display_name = excluded.display_name,
         updated_at = excluded.updated_at,
         project_json = excluded.project_json`,
    ).run(
      projectKey,
      project.framework,
      project.identity.displayName,
      new Date().toISOString(),
      JSON.stringify(project),
    );
  });
}

export function loadProjectRecord(
  projectKey: string,
): { framework: string; displayName: string } | undefined {
  return withDb((db) => {
    const row = db
      .prepare('select framework, display_name from projects where project_key = ?')
      .get(projectKey) as { framework: string; display_name: string } | undefined;
    if (!row) {
      return undefined;
    }
    return { framework: row.framework, displayName: row.display_name };
  });
}

export function tableNames(): string[] {
  return withDb(tableNameList);
}

export function saveWork(projectKey: string, kind: string, payload: unknown): void {
  withDb((db) => {
    ensureProjectRow(db, projectKey);
    const work = readWork(db, projectKey);
    work[kind] = payload;
    db.prepare('update projects set work_json = ?, updated_at = ? where project_key = ?').run(
      JSON.stringify(work),
      new Date().toISOString(),
      projectKey,
    );
  });
}

export function savePacket(projectKey: string, manifest: PacketManifest): void {
  withDb((db) => {
    assertManifestMatchesId(manifest, 'record');
    const existing = db
      .prepare('select manifest_json, manifest_hash from packets where id = ?')
      .get(manifest.id) as { manifest_json: string; manifest_hash: string } | undefined;
    if (existing) {
      let stored: PacketManifest | undefined;
      try {
        stored = JSON.parse(existing.manifest_json) as PacketManifest;
      } catch {
        stored = undefined;
      }
      if (
        !stored ||
        existing.manifest_hash !== manifest.id ||
        stored.id !== manifest.id ||
        hashManifest(stored) !== manifest.id
      ) {
        throw new PacketIntegrityError(
          'packet.not_immutable',
          manifest.id,
          'already exists with different content and was not overwritten',
        );
      }
      return;
    }
    db.prepare(
      `insert into packets (id, parent_id, project_key, schema_version, snapshot_version, manifest_json, manifest_hash, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      manifest.id,
      manifest.parentId ?? null,
      projectKey,
      manifest.schemaVersion,
      manifest.snapshotVersion,
      JSON.stringify(manifest),
      manifest.id,
      manifest.createdAt,
    );
    const insertFinding = db.prepare(
      `insert into findings (packet_id, finding_id, severity, payload_json)
       values (?, ?, ?, ?)
       on conflict(packet_id, finding_id) do update set payload_json = excluded.payload_json`,
    );
    for (const item of manifest.preflight) {
      insertFinding.run(manifest.id, item.id, item.severity, JSON.stringify(item));
    }
  });
}

export function loadPacket(
  id: string,
): { projectKey: string; manifest: PacketManifest } | undefined {
  return withDb((db) => {
    const row = db
      .prepare('select project_key, manifest_json, manifest_hash from packets where id = ?')
      .get(id) as { project_key: string; manifest_json: string; manifest_hash: string } | undefined;
    if (!row) {
      return undefined;
    }
    let manifest: PacketManifest;
    try {
      manifest = JSON.parse(row.manifest_json) as PacketManifest;
    } catch {
      throw new PacketIntegrityError(
        'packet.hash_mismatch',
        id,
        'has an unreadable stored manifest',
      );
    }
    if (row.manifest_hash !== id || manifest.id !== id) {
      throw new PacketIntegrityError(
        'packet.hash_mismatch',
        id,
        'has a stored manifest whose id or hash does not match the record',
      );
    }
    assertManifestMatchesId(manifest, 'record');
    assertPacketFilesMatchRecord(manifest);
    return {
      projectKey: row.project_key,
      manifest,
    };
  });
}

export function lineageRoot(packetId: string): string {
  return withDb((db) => {
    const select = db.prepare('select parent_id from packets where id = ?');
    let current = packetId;
    const seen = new Set<string>();
    while (!seen.has(current)) {
      seen.add(current);
      const row = select.get(current) as { parent_id: string | null } | undefined;
      if (!row?.parent_id) {
        return current;
      }
      current = row.parent_id;
    }
    return current;
  });
}

export function countDescendants(packetId: string): number {
  return withDb((db) => {
    const select = db.prepare('select id from packets where parent_id = ?');
    const seen = new Set<string>();
    const queue = [packetId];
    let count = 0;
    while (queue.length > 0) {
      const id = queue.shift();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const rows = select.all(id) as Array<{ id: string }>;
      for (const row of rows) {
        count += 1;
        queue.push(row.id);
      }
    }
    return count;
  });
}

export function saveAttempt(input: {
  key: string;
  packetId: string;
  store: string;
  dryRun: boolean;
  status: string;
  requestHash?: string;
  responseHash?: string;
  remoteIds?: Record<string, string>;
}): void {
  const now = new Date().toISOString();
  withDb((db) => {
    db.prepare(
      `insert into attempts (idempotency_key, packet_id, store, dry_run, remote_ids_json, request_hash, response_hash, status, created_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(idempotency_key) do update set
         status = excluded.status,
         response_hash = excluded.response_hash,
         remote_ids_json = excluded.remote_ids_json,
         updated_at = excluded.updated_at`,
    ).run(
      input.key,
      input.packetId,
      input.store,
      input.dryRun ? 1 : 0,
      JSON.stringify(input.remoteIds ?? {}),
      input.requestHash ?? null,
      input.responseHash ?? null,
      input.status,
      now,
      now,
    );
  });
}

export function loadAttempt(key: string):
  | {
      status: string;
      remoteIds: Record<string, string>;
      requestHash: string | null;
    }
  | undefined {
  return withDb((db) => {
    const row = db
      .prepare(
        'select status, remote_ids_json, request_hash from attempts where idempotency_key = ?',
      )
      .get(key) as
      | { status: string; remote_ids_json: string; request_hash: string | null }
      | undefined;
    if (!row) {
      return undefined;
    }
    return {
      status: row.status,
      remoteIds: JSON.parse(row.remote_ids_json) as Record<string, string>,
      requestHash: row.request_hash,
    };
  });
}

export function appendStatus(input: {
  packetId: string;
  store: string;
  internal: string;
  raw: string;
  payloadHash: string;
  source: StatusSource;
}): boolean {
  return withDb((db) => {
    const latest = db
      .prepare(
        'select payload_hash from status_events where packet_id = ? and store = ? order by id desc limit 1',
      )
      .get(input.packetId, input.store) as { payload_hash: string } | undefined;
    if (latest?.payload_hash === input.payloadHash) {
      return false;
    }
    db.prepare(
      `insert into status_events (packet_id, store, internal_status, raw_status, payload_hash, source, created_at)
       values (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.packetId,
      input.store,
      input.internal,
      input.raw,
      input.payloadHash,
      input.source,
      new Date().toISOString(),
    );
    return true;
  });
}

export function latestStatuses(packetId: string): Array<{
  store: string;
  internal: string;
  raw: string;
  source: string;
}> {
  return withDb((db) => {
    const rows = db
      .prepare(
        `select store, internal_status as internal, raw_status as raw, source
         from status_events
         where packet_id = ?
         and id in (select max(id) from status_events where packet_id = ? group by store)`,
      )
      .all(packetId, packetId) as Array<{
      store: string;
      internal: string;
      raw: string;
      source: string;
    }>;
    return rows;
  });
}

export function statusCount(packetId: string, store: string): number {
  return withDb((db) => {
    const row = db
      .prepare('select count(*) as count from status_events where packet_id = ? and store = ?')
      .get(packetId, store) as { count: number };
    return Number(row.count);
  });
}

export type StoredReviewDecision = {
  packetId: string;
  packetHash: string;
  decision: string;
  recordedAt: string;
};

export function saveReviewDecision(input: StoredReviewDecision): void {
  withDb((db) => {
    db.prepare(
      `insert into review_decisions (packet_id, packet_hash, decision, recorded_at)
       values (?, ?, ?, ?)
       on conflict(packet_id, packet_hash) do update set
         decision = excluded.decision,
         recorded_at = excluded.recorded_at`,
    ).run(input.packetId, input.packetHash, input.decision, input.recordedAt);
  });
}

export function listReviewDecisions(packetId: string): StoredReviewDecision[] {
  return withDb((db) => {
    const rows = db
      .prepare(
        `select packet_id, packet_hash, decision, recorded_at
         from review_decisions
         where packet_id = ?
         order by recorded_at`,
      )
      .all(packetId) as Array<{
      packet_id: string;
      packet_hash: string;
      decision: string;
      recorded_at: string;
    }>;
    return rows.map((row) => ({
      packetId: row.packet_id,
      packetHash: row.packet_hash,
      decision: row.decision,
      recordedAt: row.recorded_at,
    }));
  });
}

export type StoredSubmitStep = {
  packetId: string;
  store: string;
  operation: string;
  resourceId: string;
  detail: unknown;
  createdAt: string;
};

export function saveSubmitStep(input: {
  packetId: string;
  store: string;
  operation: string;
  resourceId: string;
  detail?: unknown;
  createdAt?: string;
}): StoredSubmitStep {
  const createdAt = input.createdAt ?? new Date().toISOString();
  withDb((db) => {
    db.prepare(
      `insert into submit_steps (packet_id, store, operation, resource_id, detail_json, created_at)
       values (?, ?, ?, ?, ?, ?)
       on conflict(packet_id, store, operation) do update set
         resource_id = excluded.resource_id,
         detail_json = excluded.detail_json,
         created_at = excluded.created_at`,
    ).run(
      input.packetId,
      input.store,
      input.operation,
      input.resourceId,
      JSON.stringify(input.detail ?? {}),
      createdAt,
    );
  });
  return {
    packetId: input.packetId,
    store: input.store,
    operation: input.operation,
    resourceId: input.resourceId,
    detail: input.detail ?? {},
    createdAt,
  };
}

export function listSubmitSteps(packetId: string, store?: string): StoredSubmitStep[] {
  return withDb((db) => {
    const rows = (
      store
        ? db
            .prepare(
              `select packet_id, store, operation, resource_id, detail_json, created_at
               from submit_steps
               where packet_id = ? and store = ?
               order by created_at`,
            )
            .all(packetId, store)
        : db
            .prepare(
              `select packet_id, store, operation, resource_id, detail_json, created_at
               from submit_steps
               where packet_id = ?
               order by created_at`,
            )
            .all(packetId)
    ) as Array<{
      packet_id: string;
      store: string;
      operation: string;
      resource_id: string;
      detail_json: string;
      created_at: string;
    }>;
    return rows.map((row) => ({
      packetId: row.packet_id,
      store: row.store,
      operation: row.operation,
      resourceId: row.resource_id,
      detail: JSON.parse(row.detail_json) as unknown,
      createdAt: row.created_at,
    }));
  });
}

export function loadWork<T>(projectKey: string, kind: string): T | undefined {
  if (kind === 'project') {
    return withDb((db) => {
      const row = db
        .prepare('select project_json from projects where project_key = ?')
        .get(projectKey) as { project_json: string } | undefined;
      return row ? (parseProject(row.project_json) as T | undefined) : undefined;
    });
  }
  return withDb((db) => {
    const work = readWork(db, projectKey);
    if (!Object.hasOwn(work, kind)) {
      return undefined;
    }
    return work[kind] as T;
  });
}
