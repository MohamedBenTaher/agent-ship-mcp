import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadProjectRecord, loadWork, saveProjectRecord, tableNames, withDb } from '../src/db.js';
import type { Project } from '../src/domain.js';
import { dbPath } from '../src/home.js';
import { cleanup, useHome } from './helpers.js';

// Schema written by main at b5ef52b. projects had no work_json. Pipeline payloads lived in work_items.
const MAIN_SCHEMA = `
create table projects (
  project_key text primary key,
  framework text not null,
  display_name text not null,
  updated_at text not null,
  project_json text not null
);
create table work_items (
  project_key text not null,
  kind text not null,
  payload_json text not null,
  updated_at text not null,
  primary key (project_key, kind)
);
create table packets (
  id text primary key,
  parent_id text,
  project_key text not null,
  schema_version text not null,
  snapshot_version text not null,
  manifest_json text not null,
  manifest_hash text not null,
  created_at text not null
);
`;

const PROJECT_KEY = 'harbor-key';

describe('projects migration', () => {
  const dirs: string[] = [];

  beforeEach(async () => {
    dirs.push(await useHome());
  });

  afterEach(async () => {
    await cleanup(...dirs);
    dirs.length = 0;
  });

  it('folds a database created by current main into the projects row', () => {
    const project = harborProject();
    const projectJson = JSON.stringify(project);
    const drafts = [
      { store: 'apple', locale: 'en-US', fields: { name: 'Harbor' }, groundedIn: ['user'] },
    ];
    const assets = [{ slot: 'apple.iphone', locale: 'en-US', path: 'assets/iphone.png' }];
    const captions = [{ locale: 'en-US', captureId: 'list', headline: 'List', subhead: 'Shared' }];
    const practices = [{ dataTypeId: 'email', collected: true }];
    const captures = [{ id: 'list', locale: 'en-US', sourcePath: '/tmp/list.png' }];
    const when = '2026-10-20T00:00:00.000Z';
    writeMainDatabase((db) => {
      db.prepare(
        `insert into projects (project_key, framework, display_name, updated_at, project_json)
         values (?, 'react-native', 'Harbor', ?, ?)`,
      ).run(PROJECT_KEY, when, projectJson);
      const insertWork = db.prepare(
        `insert into work_items (project_key, kind, payload_json, updated_at)
         values (?, ?, ?, ?)`,
      );
      insertWork.run(PROJECT_KEY, 'project', projectJson, when);
      insertWork.run(PROJECT_KEY, 'drafts', JSON.stringify(drafts), when);
      insertWork.run(PROJECT_KEY, 'assets', JSON.stringify(assets), when);
      insertWork.run(PROJECT_KEY, 'captions', JSON.stringify(captions), when);
      insertWork.run(PROJECT_KEY, 'practices', JSON.stringify(practices), when);
      insertWork.run(PROJECT_KEY, 'captures', JSON.stringify(captures), when);
      db.prepare(
        `insert into packets (id, parent_id, project_key, schema_version, snapshot_version, manifest_json, manifest_hash, created_at)
         values ('pkt', null, ?, 'agentship.packet.v1', '2026-10-18.1', '{"id":"pkt"}', 'pkt', ?)`,
      ).run(PROJECT_KEY, when);
    });

    const row = loadProjectRecord(PROJECT_KEY);
    assert.equal(row?.framework, 'react-native');
    assert.equal(row?.displayName, 'Harbor');
    assert.equal(loadWork<Project>(PROJECT_KEY, 'project')?.identity.displayName, 'Harbor');
    assert.deepEqual(loadWork(PROJECT_KEY, 'drafts'), drafts);
    assert.deepEqual(loadWork(PROJECT_KEY, 'assets'), assets);
    assert.deepEqual(loadWork(PROJECT_KEY, 'captions'), captions);
    assert.deepEqual(loadWork(PROJECT_KEY, 'practices'), practices);
    assert.deepEqual(loadWork(PROJECT_KEY, 'captures'), captures);
    const packetRow = withDb(
      (db) =>
        db.prepare('select project_key from packets where id = ?').get('pkt') as
          | { project_key: string }
          | undefined,
    );
    assert.equal(packetRow?.project_key, PROJECT_KEY);
    const names = tableNames();
    assert.equal(names.includes('projects'), true);
    assert.equal(names.includes('work_items'), false);
    assert.equal(names.includes('packets'), true);

    saveProjectRecord(PROJECT_KEY, {
      ...project,
      identity: { ...project.identity, displayName: 'Harbor Next' },
    });
    assert.equal(loadProjectRecord(PROJECT_KEY)?.displayName, 'Harbor Next');
    assert.deepEqual(loadWork(PROJECT_KEY, 'drafts'), drafts);
    assert.equal(tableNames().includes('work_items'), false);
  });

  it('keeps a project that lived only in work_items', () => {
    const project = harborProject();
    const drafts = [{ store: 'google', locale: 'en-US', fields: { title: 'Harbor' } }];
    writeMainDatabase((db) => {
      db.prepare(
        `insert into work_items (project_key, kind, payload_json, updated_at)
         values (?, 'project', ?, '2026-10-18T00:00:00.000Z')`,
      ).run(PROJECT_KEY, JSON.stringify(project));
      db.prepare(
        `insert into work_items (project_key, kind, payload_json, updated_at)
         values (?, 'drafts', ?, '2026-10-18T00:00:00.000Z')`,
      ).run(PROJECT_KEY, JSON.stringify(drafts));
    });

    assert.equal(loadProjectRecord(PROJECT_KEY)?.displayName, 'Harbor');
    assert.equal(loadWork<Project>(PROJECT_KEY, 'project')?.framework, 'react-native');
    assert.deepEqual(loadWork(PROJECT_KEY, 'drafts'), drafts);
    assert.equal(tableNames().includes('work_items'), false);
  });

  it('does not create work_items for a new database', () => {
    const names = tableNames();
    assert.equal(names.includes('projects'), true);
    assert.equal(names.includes('work_items'), false);
  });
});

function harborProject(): Project {
  return {
    framework: 'react-native',
    root: '/tmp/harbor',
    identity: {
      displayName: 'Harbor',
      version: '1.4.0',
      buildNumber: '12',
    },
    platforms: ['ios', 'android'],
    locales: ['en-US'],
    permissions: [],
    design: {
      source: 'extracted',
      color: {
        background: '#102030',
        surface: '#ffffff',
        text: '#111111',
        primary: '#2255aa',
        secondary: '#667788',
        accent: '#cc8800',
      },
      font: { family: 'Inter', files: [], bundledFallback: true },
      spacing: 8,
      radius: 4,
    },
    storeHints: {},
    sources: [],
  };
}

function writeMainDatabase(fill: (db: DatabaseSync) => void): void {
  const db = new DatabaseSync(dbPath());
  try {
    db.exec(MAIN_SCHEMA);
    fill(db);
  } finally {
    db.close();
  }
}
