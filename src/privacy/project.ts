import {
  assertNever,
  type DataPractice,
  type Finding,
  finding,
  type InternalPurpose,
} from '../domain.js';
import {
  loadSnapshot,
  type PlayCsvSample,
  type PrivacyMapRow,
  type StoreProjectionArea,
  type StoreProjectionRow,
  type StoreProjectionWrite,
} from '../snapshot.js';
import { assessDataTypeMap, dataTypeMapIsComplete } from './map.js';

const APPLE_ONLY = new Set(['third_party_advertising', 'developer_advertising']);
const GOOGLE_ONLY = new Set([
  'developer_communications',
  'fraud_security_compliance',
  'account_management',
]);

export function projectPrivacy(input: {
  practices: DataPractice[];
  encryptionInTransit?: boolean;
  deletionMechanism?: boolean;
}): {
  appleSheet: Record<string, unknown>;
  playCsv: string;
  findings: Finding[];
  matrix: StoreProjectionRow[];
} {
  const snapshot = loadSnapshot();
  const assessment = assessDataTypeMap(snapshot.data_type_map, input.practices);
  const findings = [...assessment.findings];
  for (const practice of input.practices) {
    for (const purpose of practice.purposes) {
      if (APPLE_ONLY.has(purpose) || GOOGLE_ONLY.has(purpose)) {
        findings.push(
          finding({
            id: 'privacy.purpose.unmapped',
            severity: 'warning',
            store: 'both',
            stage: 'metadata',
            field: purpose,
            message: `Purpose "${purpose}" exists on one store and not the other. It was not folded into a different purpose.`,
            fix: 'Confirm the destination purpose for the other store before any privacy filing.',
          }),
        );
      }
    }
    if (
      practice.usedForTracking &&
      !practice.shared &&
      !practice.purposes.includes('third_party_advertising') &&
      !practice.purposes.includes('developer_advertising')
    ) {
      findings.push(
        finding({
          id: 'privacy.purpose.unmapped',
          severity: 'warning',
          store: 'google',
          stage: 'metadata',
          field: practice.dataTypeId,
          message: `${practice.dataTypeId} is marked used for tracking without a Play advertising purpose or a share.`,
          fix: 'Add an advertising purpose or shared=true, then confirm it.',
        }),
      );
    }
  }
  const appleSheet = {
    status: 'checklist',
    writeEndpoint: 'unverified',
    purposes: snapshot.apple.privacy_purposes.items,
    practices: input.practices.map((practice) => {
      const row = assessment.byId.get(practice.dataTypeId);
      return {
        dataTypeId: practice.dataTypeId,
        crosswalk: row?.status ?? 'unmapped',
        apple: endpoint(row?.apple),
        google: endpoint(row?.google),
        collected: appleCollected(practice),
        linkedToUser: practice.linkedToUser,
        usedForTracking: practice.usedForTracking,
        purposes: practice.purposes.filter((purpose) => !GOOGLE_ONLY.has(purpose)),
        ...(practice.onDeviceOnly ? { onDeviceOnly: true } : {}),
        note: practiceNote(practice, row),
      };
    }),
  };
  return {
    appleSheet,
    playCsv: renderPlayCsv(input, findings, assessment.byId),
    findings,
    matrix: projectStoreMatrix(),
  };
}

export function projectStoreMatrix(): StoreProjectionRow[] {
  const rows = loadSnapshot().store_projection?.rows ?? [];
  return rows.map((row) => {
    const area = knownArea(row.area);
    const write = knownWrite(row.write);
    return {
      id: row.id,
      area,
      field: row.field,
      apple: row.apple,
      google: row.google,
      write,
    };
  });
}

function knownArea(area: string): StoreProjectionArea {
  switch (area) {
    case 'asset':
    case 'metadata':
    case 'review':
      return area;
    default:
      return assertNever(area as never, 'store projection area');
  }
}

function knownWrite(write: string): StoreProjectionWrite {
  switch (write) {
    case 'api':
    case 'checklist':
    case 'none':
      return write;
    default:
      return assertNever(write as never, 'store projection write');
  }
}

function appleCollected(practice: DataPractice): boolean {
  if (practice.onDeviceOnly) {
    return false;
  }
  return practice.collected && !practice.ephemeral;
}

function filedPractice(practice: DataPractice): DataPractice {
  if (!practice.onDeviceOnly) {
    return practice;
  }
  return { ...practice, collected: false, shared: false };
}

export { dataTypeMapIsComplete };

export function playCsvIsImportable(csv: string): boolean {
  const rows = csv
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  return csv.includes('# importable: yes') && rows.length > 1;
}

function endpoint(value: PrivacyMapRow['apple']): { category: string; label: string } | undefined {
  if (!value?.label) {
    return undefined;
  }
  return { category: value.category, label: value.label };
}

function practiceNote(practice: DataPractice, row: PrivacyMapRow | undefined): string | undefined {
  const notes: string[] = [];
  if (practice.onDeviceOnly) {
    notes.push(
      'On-device-only data is not collected on either store. The practice stays on the packet.',
    );
  }
  if (practice.ephemeral) {
    notes.push(
      'Ephemeral processing is omitted from the Apple sheet and kept on the Play checklist.',
    );
  }
  if (row?.note) {
    notes.push(row.note.trim());
  }
  if (!row) {
    notes.push('No snapshot row for this data type.');
  }
  return notes.length > 0 ? notes.join(' ') : undefined;
}

function renderPlayCsv(
  input: {
    practices: DataPractice[];
    encryptionInTransit?: boolean;
    deletionMechanism?: boolean;
  },
  findings: Finding[],
  byId: Map<string, PrivacyMapRow>,
): string {
  const blocked = findings.filter(
    (item) =>
      item.severity === 'blocker' &&
      (item.id === 'privacy.map.incomplete' || item.id === 'privacy.unmapped'),
  );
  if (blocked.length > 0) {
    return [
      '# NOT SUBMITTABLE.',
      ...blocked.map((item) => `# ${item.id}: ${item.message}`),
      ...blocked.map((item) => `# fix: ${item.fix}`),
    ].join('\n');
  }
  const sample = loadSnapshot().data_type_map?.play_sample;
  const lines = [
    '# Reviewed privacy projection. Apple filing stays a checklist until a write endpoint is verified.',
    '# Play question ids are written only for verified rows whose ids are in the Data safety help sample.',
    securityLine('encryption_in_transit', input.encryptionInTransit),
    securityLine('deletion_mechanism', input.deletionMechanism),
  ];
  const unverified = findings.filter((item) => item.id === 'privacy.map.unverified');
  if (unverified.length > 0) {
    lines.push(
      `# Unverified types are not a Play import: ${unverified.map((item) => item.field).join(', ')}`,
    );
  }
  const importable =
    input.practices.length > 0 &&
    input.practices.every(
      (practice) => !practice.onDeviceOnly && canFile(byId.get(practice.dataTypeId)),
    );
  lines.push(`# importable: ${importable ? 'yes' : 'no'}`);
  if (sample) {
    lines.push(sample.columns.join(','));
  }
  for (const practice of input.practices) {
    lines.push(...practiceLines(filedPractice(practice), byId.get(practice.dataTypeId), sample));
  }
  return lines.join('\n');
}

function securityLine(name: string, value: boolean | undefined): string {
  const shown = value === undefined ? 'unset' : value ? 'true' : 'false';
  return `# ${name}: ${shown} (Play security question; the fetched sample does not publish this question id)`;
}

function canFile(row: PrivacyMapRow | undefined): boolean {
  return Boolean(
    row && row.status === 'verified' && row.google?.question_id && row.google.category_question_id,
  );
}

function practiceLines(
  practice: DataPractice,
  row: PrivacyMapRow | undefined,
  sample: PlayCsvSample | undefined,
): string[] {
  if (!row) {
    return [`# ${practice.dataTypeId} | no crosswalk row`];
  }
  if (practice.onDeviceOnly) {
    const appleLabel = row.apple ? `${row.apple.category} / ${row.apple.label}` : 'missing';
    const googleLabel = row.google ? `${row.google.category} / ${row.google.label}` : 'missing';
    return [
      `# ${practice.dataTypeId} | Apple: ${appleLabel} | Google Play: ${googleLabel} | onDeviceOnly=true | omitted from both collected sets`,
    ];
  }
  const apple = row.apple ? `${row.apple.category} / ${row.apple.label}` : 'missing';
  const google = row.google ? `${row.google.category} / ${row.google.label}` : 'missing';
  const summary = `# ${practice.dataTypeId} | Apple: ${apple} | Google Play: ${google} | collected=${practice.collected} shared=${practice.shared} optional=${practice.optional} ephemeral=${practice.ephemeral} purposes=${practice.purposes.join('|') || 'none'}`;
  if (!canFile(row) || !sample || !row.google?.question_id || !row.google.category_question_id) {
    const reason =
      row.status === 'unverified'
        ? 'unverified row is not filed'
        : 'question id is not in the fetched Data safety sample';
    return [`${summary} | ${reason}`];
  }
  const typeId = row.google.question_id;
  const multiple = sample.requirements.multiple_choice;
  const single = sample.requirements.single_choice;
  const label = `${row.google.category} / ${row.google.label}`;
  const lines = [
    summary,
    csvRow([row.google.category_question_id, typeId, 'TRUE', multiple, label]),
  ];
  if (practice.collected) {
    lines.push(
      csvRow([
        fill(sample.usage.collection_and_sharing, typeId),
        sample.usage.only_collected,
        'TRUE',
        multiple,
        `${row.google.label} / Collected`,
      ]),
    );
  }
  if (practice.shared) {
    lines.push(
      csvRow([
        fill(sample.usage.collection_and_sharing, typeId),
        sample.usage.only_shared,
        'TRUE',
        multiple,
        `${row.google.label} / Shared`,
      ]),
    );
  }
  if (practice.ephemeral) {
    lines.push(
      csvRow([
        fill(sample.usage.ephemeral, typeId),
        '',
        'TRUE',
        sample.requirements.maybe_required,
        `${row.google.label} / Ephemeral`,
      ]),
    );
  }
  if (practice.collected || practice.shared) {
    const control = practice.optional
      ? sample.usage.control_optional
      : sample.usage.control_required;
    lines.push(
      csvRow([
        fill(sample.usage.user_control, typeId),
        control,
        'TRUE',
        single,
        `${row.google.label} / ${practice.optional ? 'Optional' : 'Required'}`,
      ]),
    );
  }
  for (const purpose of practice.purposes) {
    const response = playPurposeId(purpose, sample.purposes);
    if (!response) {
      continue;
    }
    if (practice.collected) {
      lines.push(
        csvRow([
          fill(sample.usage.collection_purpose, typeId),
          response,
          'TRUE',
          multiple,
          `${row.google.label} / ${purpose}`,
        ]),
      );
    }
    if (practice.shared) {
      lines.push(
        csvRow([
          fill(sample.usage.sharing_purpose, typeId),
          response,
          'TRUE',
          multiple,
          `${row.google.label} / shared ${purpose}`,
        ]),
      );
    }
  }
  return lines;
}

function playPurposeId(
  purpose: InternalPurpose,
  purposes: Record<string, string>,
): string | undefined {
  switch (purpose) {
    case 'app_functionality':
    case 'analytics':
    case 'personalization':
    case 'developer_communications':
    case 'fraud_security_compliance':
    case 'account_management':
      return purposes[purpose];
    case 'third_party_advertising':
    case 'developer_advertising':
    case 'other':
      return undefined;
    default:
      return assertNever(purpose, 'playPurposeId');
  }
}

function fill(template: string, typeId: string): string {
  return template.replaceAll('{type}', typeId);
}

function csvRow(cells: string[]): string {
  return cells.map(csvCell).join(',');
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}
