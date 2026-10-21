import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DataPractice } from '../src/domain.js';
import { projectPrivacy, projectStoreMatrix } from '../src/privacy/project.js';
import { loadSnapshot, resetSnapshotCache } from '../src/snapshot.js';

function practice(
  overrides: Partial<DataPractice> & Pick<DataPractice, 'dataTypeId'>,
): DataPractice {
  return {
    collected: true,
    shared: false,
    linkedToUser: false,
    usedForTracking: false,
    optional: false,
    ephemeral: false,
    purposes: ['app_functionality'],
    ...overrides,
  };
}

describe('privacy projection', () => {
  it('warns when a purpose exists on only one store', () => {
    resetSnapshotCache();
    const projected = projectPrivacy({
      practices: [practice({ dataTypeId: 'email', purposes: ['fraud_security_compliance'] })],
    });
    const purpose = projected.findings.find(
      (item) =>
        item.id === 'privacy.purpose.unmapped' && item.field === 'fraud_security_compliance',
    );
    assert.equal(purpose?.severity, 'warning');
    assert.match(purpose?.message ?? '', /was not folded/);
  });

  it('warns when tracking has no Play advertising purpose or share', () => {
    const projected = projectPrivacy({
      practices: [
        practice({
          dataTypeId: 'email',
          usedForTracking: true,
          shared: false,
          purposes: ['app_functionality'],
        }),
      ],
    });
    const purpose = projected.findings.find(
      (item) => item.id === 'privacy.purpose.unmapped' && item.field === 'email',
    );
    assert.equal(purpose?.severity, 'warning');
    assert.equal(purpose?.store, 'google');
  });

  it('omits on-device-only data from both collected sets and keeps the practice', () => {
    const projected = projectPrivacy({
      practices: [practice({ dataTypeId: 'email', onDeviceOnly: true, collected: true })],
    });
    const sheet = projected.appleSheet.practices as Array<Record<string, unknown>>;
    assert.equal(sheet[0]?.dataTypeId, 'email');
    assert.equal(sheet[0]?.collected, false);
    assert.equal(sheet[0]?.onDeviceOnly, true);
    assert.match(String(sheet[0]?.note), /not collected on either store/);
    assert.match(projected.playCsv, /onDeviceOnly=true/);
    assert.match(projected.playCsv, /omitted from both collected sets/);
    assert.equal(projected.playCsv.includes('PSL_'), false);
    assert.match(projected.playCsv, /# importable: no/);
  });

  it('does not mark a verified type importable when the sample has no question id', () => {
    resetSnapshotCache();
    const email = loadSnapshot().data_type_map?.rows.find((row) => row.id === 'email');
    assert.equal(email?.status, 'verified');
    assert.equal(email?.google?.question_id, undefined);
    const projected = projectPrivacy({ practices: [practice({ dataTypeId: 'email' })] });
    assert.match(projected.playCsv, /# importable: no/);
    assert.equal(projected.playCsv.includes('PSL_EMAIL'), false);
    assert.match(projected.playCsv, /question id is not in the fetched Data safety sample/);
  });

  it('projects asset, metadata, and review rows from the snapshot', () => {
    resetSnapshotCache();
    const matrix = projectStoreMatrix();
    const areas = new Set(matrix.map((row) => row.area));
    assert.equal(areas.has('asset'), true);
    assert.equal(areas.has('metadata'), true);
    assert.equal(areas.has('review'), true);
    const feature = matrix.find((row) => row.id === 'feature_graphic');
    assert.match(feature?.apple ?? '', /No feature graphic/);
    assert.equal(feature?.write, 'api');
    const nutrition = matrix.find((row) => row.id === 'privacy_nutrition');
    assert.equal(nutrition?.write, 'checklist');
    assert.match(nutrition?.apple ?? '', /write endpoint is verified/);
    const age = matrix.find((row) => row.id === 'age_rating');
    assert.equal(age?.write, 'checklist');
    const appRecord = matrix.find((row) => row.id === 'app_record');
    assert.match(appRecord?.apple ?? '', /POST \/v1\/apps is not called/);
    const fromEngine = projectPrivacy({ practices: [] }).matrix;
    assert.deepEqual(
      fromEngine.map((row) => row.id),
      matrix.map((row) => row.id),
    );
    assert.equal(fromEngine.length > 0, true);
  });
});
