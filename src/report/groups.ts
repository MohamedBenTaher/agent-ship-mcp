import type { Finding } from '../domain.js';

export type DogfoodGroup = 'inputs' | 'project' | 'screenshots' | 'privacy' | 'warnings';

export type GroupedFindings = Record<DogfoodGroup, Finding[]>;

const INPUT_IDS = new Set([
  'apple.privacy_policy_url.missing',
  'google.privacy_policy_url.missing',
  'apple.support_url.missing',
  'apple.marketing_url.missing',
  'asset.play_icon',
  'metadata.required.missing',
  'metadata.copy.ungrounded',
  'apple.demo_account.missing',
  'locale.draft_translation',
]);

export function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const item of findings) {
    const key = `${item.severity}|${item.id}|${item.store}|${item.field ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'blocker' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * The same gap can arrive twice: once as a dedicated blocker and once as
 * `metadata.required.missing` for the same field. Keep the specific one.
 */
export function normalizeFindings(findings: Finding[]): Finding[] {
  const coveredFields = new Set<string>();
  for (const item of findings) {
    if (
      item.id === 'apple.privacy_policy_url.missing' ||
      item.id === 'google.privacy_policy_url.missing'
    ) {
      coveredFields.add('privacyPolicyUrl');
    }
    if (item.id === 'apple.support_url.missing') {
      coveredFields.add('supportUrl');
    }
  }
  return findings.filter(
    (item) =>
      !(
        item.id === 'metadata.required.missing' &&
        item.field !== undefined &&
        coveredFields.has(item.field)
      ),
  );
}

export function groupFindings(findings: Finding[]): GroupedFindings {
  const groups: GroupedFindings = {
    inputs: [],
    project: [],
    screenshots: [],
    privacy: [],
    warnings: [],
  };
  for (const item of findings) {
    if (item.severity === 'warning') {
      groups.warnings.push(item);
      continue;
    }
    if (item.id.startsWith('asset.capture') || item.id === 'asset.spec') {
      groups.screenshots.push(item);
    } else if (item.id.startsWith('privacy.')) {
      groups.privacy.push(item);
    } else if (INPUT_IDS.has(item.id)) {
      groups.inputs.push(item);
    } else {
      groups.project.push(item);
    }
  }
  return groups;
}
