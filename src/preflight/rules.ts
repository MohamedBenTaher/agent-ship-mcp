import type { Severity } from '../domain.js';
import { loadSnapshot, type Snapshot, unverifiedIds } from '../snapshot.js';

export type RuleEvidence = 'verified' | 'conflict' | 'unverified' | 'spec';

export type PreflightRule = {
  id: string;
  severity: Severity;
  evidence: RuleEvidence;
  /** Snapshot unverified id this rule must not block on. */
  avoidsUnverified?: string;
};

/**
 * Blockers cite verified snapshot rows or a spec rule that is not a store number.
 * A blocker that points at an unverified snapshot id fails the loader test.
 */
export const PREFLIGHT_RULES: PreflightRule[] = [
  { id: 'project.framework.ambiguous', severity: 'blocker', evidence: 'spec' },
  { id: 'project.identity.ios', severity: 'blocker', evidence: 'spec' },
  { id: 'project.identity.android', severity: 'blocker', evidence: 'spec' },
  { id: 'project.identity.dynamic_config', severity: 'blocker', evidence: 'spec' },
  { id: 'project.identity.conflict', severity: 'blocker', evidence: 'spec' },
  { id: 'project.root.missing', severity: 'blocker', evidence: 'spec' },
  { id: 'apple.privacy_policy_url.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'google.privacy_policy_url.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'apple.support_url.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'apple.permission_reason.missing', severity: 'blocker', evidence: 'spec' },
  { id: 'asset.capture.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'asset.spec', severity: 'blocker', evidence: 'verified' },
  { id: 'asset.play_icon', severity: 'blocker', evidence: 'verified' },
  { id: 'play.feature_graphic.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'metadata.limit', severity: 'blocker', evidence: 'verified' },
  { id: 'metadata.copy.ungrounded', severity: 'blocker', evidence: 'spec' },
  { id: 'metadata.required.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'metadata.play_title.emoji', severity: 'blocker', evidence: 'verified' },
  { id: 'metadata.title_claim', severity: 'blocker', evidence: 'verified' },
  { id: 'apple.demo_account.missing', severity: 'blocker', evidence: 'verified' },
  { id: 'privacy.map.incomplete', severity: 'blocker', evidence: 'spec' },
  { id: 'packet.confirm.missing', severity: 'blocker', evidence: 'spec' },
  { id: 'privacy.purpose.unmapped', severity: 'warning', evidence: 'spec' },
  { id: 'privacy.unmapped', severity: 'blocker', evidence: 'spec' },
  {
    id: 'privacy.map.unverified',
    severity: 'warning',
    evidence: 'unverified',
    avoidsUnverified: 'privacy_crosswalk_unverified_rows',
  },
  { id: 'design.splash.missing', severity: 'blocker', evidence: 'spec' },
  { id: 'design.tokens.inferred', severity: 'warning', evidence: 'spec' },
  { id: 'apple.ipad.support_unknown', severity: 'warning', evidence: 'spec' },
  {
    id: 'apple.icon.unverified_spec',
    severity: 'warning',
    evidence: 'unverified',
    avoidsUnverified: 'apple_marketing_icon',
  },
  {
    id: 'apple.screenshot_class.conflict',
    severity: 'warning',
    evidence: 'conflict',
  },
  { id: 'metadata.policy_wording', severity: 'warning', evidence: 'verified' },
  { id: 'metadata.play_short.format', severity: 'warning', evidence: 'verified' },
  { id: 'privacy.permission.undeclared', severity: 'warning', evidence: 'spec' },
  { id: 'asset.capture.upscale', severity: 'warning', evidence: 'spec' },
  { id: 'metadata.locale.unsupported', severity: 'blocker', evidence: 'verified' },
  { id: 'locale.draft_translation', severity: 'warning', evidence: 'spec' },
  { id: 'locale.defaulted', severity: 'warning', evidence: 'spec' },
];

export function assertBlockersAreVerified(snapshot: Snapshot = loadSnapshot()): void {
  const unverified = unverifiedIds(snapshot);
  for (const rule of PREFLIGHT_RULES) {
    if (rule.severity !== 'blocker') {
      continue;
    }
    if (rule.evidence === 'unverified' || rule.evidence === 'conflict') {
      throw new Error(`Blocker ${rule.id} is wired to ${rule.evidence} evidence`);
    }
    if (rule.avoidsUnverified && unverified.has(rule.avoidsUnverified)) {
      throw new Error(
        `Blocker ${rule.id} depends on unverified snapshot id ${rule.avoidsUnverified}`,
      );
    }
  }
  const icon = PREFLIGHT_RULES.find((rule) => rule.id === 'apple.icon.unverified_spec');
  if (!icon || icon.severity === 'blocker') {
    throw new Error('apple.icon.unverified_spec must stay a warning');
  }
  if (!unverified.has('apple_marketing_icon')) {
    throw new Error(
      'Expected apple_marketing_icon to remain unverified until the icon spec is re-read',
    );
  }
  const privacyRow = PREFLIGHT_RULES.find((rule) => rule.id === 'privacy.map.unverified');
  if (!privacyRow || privacyRow.severity === 'blocker') {
    throw new Error('privacy.map.unverified must stay a warning');
  }
  if (!unverified.has('privacy_crosswalk_unverified_rows')) {
    throw new Error(
      'Expected privacy_crosswalk_unverified_rows to remain unverified so those rows cannot block',
    );
  }
}
