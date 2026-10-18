import { type DataPractice, type Finding, finding } from '../domain.js';
import { loadSnapshot } from '../snapshot.js';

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
}): { appleSheet: Record<string, unknown>; playCsv: string; findings: Finding[] } {
  const snapshot = loadSnapshot();
  const findings: Finding[] = [
    finding({
      id: 'privacy.map.incomplete',
      severity: 'blocker',
      store: 'both',
      stage: 'metadata',
      message:
        'The privacy data-type crosswalk is unfinished. v1 will not file Apple privacy answers or a Play Data safety CSV.',
      fix: 'Import every official data type into snapshot.yaml with a source URL, then review each row.',
    }),
  ];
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
    practices: input.practices.map((practice) => ({
      dataTypeId: practice.dataTypeId,
      collected: practice.collected && !practice.ephemeral,
      linkedToUser: practice.linkedToUser,
      usedForTracking: practice.usedForTracking,
      purposes: practice.purposes.filter((purpose) => !GOOGLE_ONLY.has(purpose)),
      note: practice.ephemeral
        ? 'Ephemeral processing is omitted from the Apple sheet and kept on the Play checklist.'
        : undefined,
    })),
  };
  const playCsv = [
    '# NOT SUBMITTABLE. Data-type question ids have not been imported from the Play sample CSV.',
    `# encryption_in_transit,${input.encryptionInTransit ? 'TRUE' : ''}`,
    `# deletion_mechanism,${input.deletionMechanism ? 'TRUE' : ''}`,
    ...input.practices.map(
      (practice) =>
        `# ${practice.dataTypeId},collected=${practice.collected},shared=${practice.shared},optional=${practice.optional},ephemeral=${practice.ephemeral}`,
    ),
  ].join('\n');
  return { appleSheet, playCsv, findings };
}

export function dataTypeMapIsComplete(): boolean {
  const snapshot = loadSnapshot() as { data_type_map?: unknown };
  return Array.isArray(snapshot.data_type_map) && snapshot.data_type_map.length > 0;
}
