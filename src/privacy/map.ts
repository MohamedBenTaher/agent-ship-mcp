import { assertNever, type DataPractice, type Finding, finding } from '../domain.js';
import {
  type DataTypeMap,
  loadSnapshot,
  type PrivacyEndpoint,
  type PrivacyMapRow,
  type PrivacyMapStatus,
} from '../snapshot.js';

export type PrivacyAssessment = {
  findings: Finding[];
  gaps: string[];
  byId: Map<string, PrivacyMapRow>;
};

export function loadDataTypeMap(): DataTypeMap | undefined {
  return loadSnapshot().data_type_map;
}

export function dataTypeMapIsComplete(): boolean {
  return assessDataTypeMap(loadDataTypeMap(), []).gaps.length === 0;
}

export function assessDataTypeMap(
  map: DataTypeMap | undefined,
  practices: DataPractice[],
): PrivacyAssessment {
  const gaps = coverageGaps(map);
  const findings: Finding[] = [];
  if (gaps.length > 0) {
    findings.push(
      finding({
        id: 'privacy.map.incomplete',
        severity: 'blocker',
        store: 'both',
        stage: 'metadata',
        message: `The privacy data-type map does not cover both stores. Missing: ${gaps.join('; ')}.`,
        fix: 'Add the named type to data_type_map in docs/requirements/snapshot.yaml in both directions. Mark the row unverified if the official pages do not support a pairing. Unverified rows warn and do not block.',
      }),
    );
  }
  const byId = new Map((map?.rows ?? []).map((row) => [row.id, row]));
  for (const practice of practices) {
    const row = byId.get(practice.dataTypeId);
    if (!row) {
      findings.push(unmappedPractice(practice.dataTypeId));
      continue;
    }
    const status = knownStatus(row);
    if (status === undefined) {
      continue;
    }
    switch (status) {
      case 'unverified':
        findings.push(unverifiedPractice(row));
        break;
      case 'verified': {
        const missing = missingSide(row);
        if (missing) {
          findings.push(unmappedSide(row, missing));
        }
        break;
      }
      default:
        assertNever(status, 'privacy row status');
    }
  }
  return { findings, gaps, byId };
}

function coverageGaps(map: DataTypeMap | undefined): string[] {
  if (!map || !Array.isArray(map.rows) || map.rows.length === 0) {
    return ['data_type_map has no rows'];
  }
  const gaps: string[] = [];
  const appleLabels = new Set(
    map.rows.map((row) => row.apple?.label).filter((label): label is string => Boolean(label)),
  );
  const googleLabels = new Set(
    map.rows.map((row) => row.google?.label).filter((label): label is string => Boolean(label)),
  );
  for (const label of map.apple_types ?? []) {
    if (!appleLabels.has(label)) {
      gaps.push(`Apple "${label}" has no crosswalk row (Apple to Google)`);
    }
  }
  for (const label of map.google_types ?? []) {
    if (!googleLabels.has(label)) {
      gaps.push(`Google Play "${label}" has no crosswalk row (Google to Apple)`);
    }
  }
  for (const row of map.rows) {
    const status = knownStatus(row);
    if (!status) {
      gaps.push(`${row.id} has status "${String(row.status)}", expected verified or unverified`);
      continue;
    }
    if (status !== 'verified') {
      continue;
    }
    const missing = missingSide(row);
    if (missing) {
      gaps.push(`${row.id} is verified and has no ${missing} data type`);
    }
  }
  return gaps;
}

function knownStatus(row: PrivacyMapRow): PrivacyMapStatus | undefined {
  if (row.status === 'verified' || row.status === 'unverified') {
    return row.status;
  }
  return undefined;
}

function missingSide(row: PrivacyMapRow): 'Apple' | 'Google Play' | undefined {
  if (!row.apple?.label) {
    return 'Apple';
  }
  if (!row.google?.label) {
    return 'Google Play';
  }
  return undefined;
}

function unmappedPractice(id: string): Finding {
  return finding({
    id: 'privacy.unmapped',
    severity: 'blocker',
    store: 'both',
    stage: 'metadata',
    field: id,
    message: `Required data type "${id}" has no reviewed privacy crosswalk row. Apple: missing. Google Play: missing.`,
    fix: `Add a data_type_map row for "${id}" in docs/requirements/snapshot.yaml with both store labels and a source, or remove the practice. A missing row blocks sealing.`,
  });
}

function unmappedSide(row: PrivacyMapRow, missing: 'Apple' | 'Google Play'): Finding {
  return finding({
    id: 'privacy.unmapped',
    severity: 'blocker',
    store: 'both',
    stage: 'metadata',
    field: row.id,
    message: `Required data type "${row.id}" is marked verified but has no ${missing} label. Apple: ${endpointText(row.apple)}. Google Play: ${endpointText(row.google)}.`,
    fix: `Add the missing ${missing} label to the "${row.id}" row in docs/requirements/snapshot.yaml, or mark that row unverified so it warns instead of blocking.`,
  });
}

function unverifiedPractice(row: PrivacyMapRow): Finding {
  const note = row.note?.trim();
  return finding({
    id: 'privacy.map.unverified',
    severity: 'warning',
    store: 'both',
    stage: 'metadata',
    field: row.id,
    message: `${row.id} is an unverified privacy crosswalk row and does not block sealing. Apple: ${endpointText(row.apple)}. Google Play: ${endpointText(row.google)}.${note ? ` ${note}` : ''}`,
    fix: 'Re-read the Apple privacy details page and the Play Data safety page, then set the snapshot row to verified, or remove the practice.',
  });
}

function endpointText(endpoint: PrivacyEndpoint | undefined): string {
  if (!endpoint?.label) {
    return 'missing';
  }
  return `${endpoint.category} / ${endpoint.label}`;
}
