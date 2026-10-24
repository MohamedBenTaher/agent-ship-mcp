import type { DataPractice, Permission, Project } from '../domain.js';
import { loadSnapshot } from '../snapshot.js';
import { assessDataTypeMap } from './map.js';

export type PrivacyPolicyInput = {
  appName: string;
  companyName: string;
  contactEmail: string;
  effectiveDate: string;
  websiteUrl?: string;
  address?: string;
  practices: DataPractice[];
  permissions: Permission[];
  encryptionInTransit?: boolean;
  deletionMechanism?: boolean;
  retention?: string;
  thirdParties?: string[];
  childrenDirected?: boolean;
  jurisdiction?: string;
};

export type PrivacyPolicyDraft = {
  markdown: string;
  warnings: string[];
  missing: string[];
};

const PURPOSE_TEXT: Record<string, string> = {
  app_functionality: 'provide the app and its features',
  analytics: 'understand how the app is used so it can be improved',
  personalization: 'personalize content and preferences',
  third_party_advertising: 'show advertising from third parties',
  developer_advertising: 'promote our own products',
  developer_communications: 'contact you about the app, updates, or support',
  fraud_security_compliance: 'prevent fraud and meet legal obligations',
  account_management: 'manage your account',
  other: 'other purposes described in the app',
};

export function generatePrivacyPolicy(input: PrivacyPolicyInput): PrivacyPolicyDraft {
  const snapshot = loadSnapshot();
  const assessment = assessDataTypeMap(snapshot.data_type_map, input.practices);
  const warnings: string[] = [];
  const missing: string[] = [];

  const rows = input.practices.map((practice) => {
    const row = assessment.byId.get(practice.dataTypeId);
    const label =
      row?.apple?.label ?? row?.google?.label ?? practice.dataTypeId.replaceAll('_', ' ');
    const purposes = practice.purposes.map((purpose) => PURPOSE_TEXT[purpose] ?? purpose);
    return {
      label,
      collected: practice.collected,
      shared: practice.shared,
      linked: practice.linkedToUser,
      tracking: practice.usedForTracking,
      ephemeral: practice.ephemeral,
      purposes,
    };
  });

  if (input.practices.length === 0) {
    missing.push('data practices (run map_store_differences first)');
  }
  if (!input.retention) {
    missing.push('data retention period');
  }
  if (!input.thirdParties || input.thirdParties.length === 0) {
    missing.push('third-party recipients (if any)');
  }
  if (input.encryptionInTransit === undefined) {
    missing.push('whether data is encrypted in transit');
  }
  if (input.deletionMechanism === undefined) {
    missing.push('how a user can request deletion');
  }
  if (missing.length > 0) {
    warnings.push(`Fill these before publishing: ${missing.join(', ')}.`);
  }
  if (rows.some((row) => row.ephemeral)) {
    warnings.push(
      'Some practices are marked ephemeral. The stores define collected differently; confirm how each store should treat them.',
    );
  }
  if (rows.some((row) => row.tracking)) {
    warnings.push(
      'Tracking is declared. Confirm the tracking prompt and Apple tracking consent are handled in the app.',
    );
  }

  const lines: string[] = [
    `# Privacy policy for ${input.appName}`,
    '',
    `**Draft status:** this draft was generated from the app project and the privacy answers recorded with AgentShipMCP. It is not legal advice. Review it, fill the TODO markers, then host it and set \`privacyPolicyUrl\` before submitting.`,
    '',
    `**Effective date:** ${input.effectiveDate}`,
    '',
    `**Controller:** ${input.companyName}${input.address ? `, ${input.address}` : ''}`,
    '',
    '## What this policy covers',
    '',
    `${input.appName} is provided by ${input.companyName}. This policy explains what data the app collects, why, and what choices you have.`,
    '',
  ];

  if (rows.length === 0) {
    lines.push(
      '## Data we collect',
      '',
      'TODO: no data practices were recorded. Complete the privacy mapping and regenerate this policy.',
      '',
    );
  } else {
    lines.push(
      '## Data we collect',
      '',
      '| Category | Collected | Shared | Linked to you | Used for tracking | Why |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const row of rows) {
      lines.push(
        `| ${row.label} | ${row.collected ? 'yes' : 'no'} | ${row.shared ? 'yes' : 'no'} | ${row.linked ? 'yes' : 'no'} | ${row.tracking ? 'yes' : 'no'} | ${row.purposes.join('; ') || 'not stated'} |`,
      );
    }
    lines.push('');
  }

  lines.push('## How we use data', '');
  for (const row of rows) {
    if (row.collected && row.purposes.length > 0) {
      lines.push(`- ${row.label}: to ${row.purposes.join('; ')}.`);
    }
  }
  if (!rows.some((row) => row.collected)) {
    lines.push('TODO: describe how each collected category is used.');
  }
  lines.push('');

  lines.push(
    '## Sharing',
    '',
    input.thirdParties && input.thirdParties.length > 0
      ? `We share data with: ${input.thirdParties.join(', ')}.`
      : 'TODO: list third-party recipients (SDKs, processors) or state that data is not shared.',
    '',
    '## Security and retention',
    '',
    input.encryptionInTransit === undefined
      ? 'Encryption in transit: TODO.'
      : `Encryption in transit: ${input.encryptionInTransit ? 'data is encrypted in transit' : 'data is not encrypted in transit'}.`,
    '',
    input.retention
      ? `Retention: ${input.retention}.`
      : 'Retention: TODO: state how long each category is kept.',
    '',
    '## Your choices',
    '',
    input.deletionMechanism === undefined
      ? 'Deletion: TODO: explain how a user can request deletion.'
      : `Deletion: ${input.deletionMechanism ? 'the app provides a deletion mechanism' : 'deletion is handled on request'}; contact ${input.contactEmail}.`,
    '',
    '## Children',
    '',
    input.childrenDirected
      ? 'The app is directed to children. Additional regional requirements may apply; confirm with counsel.'
      : 'The app is not directed to children. TODO: confirm this against your store declarations.',
    '',
    '## Changes',
    '',
    'We may update this policy. Material changes will be announced in the app or on the website.',
    '',
    '## Contact',
    '',
    `${input.companyName}${input.websiteUrl ? `, ${input.websiteUrl}` : ''} — ${input.contactEmail}`,
    '',
    input.jurisdiction
      ? `Governing-law notes: ${input.jurisdiction}.`
      : 'TODO: jurisdiction and legal basis, if required.',
    '',
  );

  return { markdown: lines.join('\n'), warnings, missing };
}

export function projectNameForPolicy(project: Project): string {
  return project.identity.displayName;
}
