import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { listReviewDecisions, saveReviewDecision } from '../db.js';
import { assertNever, hashManifest, type PacketManifest } from '../domain.js';
import { packetDir } from '../home.js';

export const REVIEW_DECISIONS = ['approved', 'rejected'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export type ReviewDecisionRecord = {
  packetId: string;
  decision: ReviewDecision;
  packetHash: string;
  recordedAt: string;
};

export type ApprovalGap =
  | { kind: 'ok'; currentHash: string; recordedAt: string }
  | { kind: 'missing'; currentHash: string }
  | { kind: 'rejected'; currentHash: string; recordedAt: string }
  | { kind: 'mismatch'; currentHash: string; recordedHashes: string[] };

export type RecordedReview = ReviewDecisionRecord & {
  currentPacketHash: string;
  matchesCurrent: boolean;
};

export function packetContentHash(manifest: PacketManifest): string {
  return hashManifest(manifest);
}

export function approvalGap(manifest: PacketManifest): ApprovalGap {
  const currentHash = packetContentHash(manifest);
  const decisions = recordedDecisions(manifest.id);
  const current = decisions.find((item) => item.packetHash === currentHash);
  if (current?.decision === 'approved') {
    return { kind: 'ok', currentHash, recordedAt: current.recordedAt };
  }
  if (current?.decision === 'rejected') {
    return { kind: 'rejected', currentHash, recordedAt: current.recordedAt };
  }
  if (decisions.length > 0) {
    return {
      kind: 'mismatch',
      currentHash,
      recordedHashes: decisions.map((item) => item.packetHash),
    };
  }
  return { kind: 'missing', currentHash };
}

export function approvalManualStep(
  packetId: string,
  gap: Exclude<ApprovalGap, { kind: 'ok' }>,
): { title: string; detail: string } {
  switch (gap.kind) {
    case 'missing':
      return {
        title: 'review.approval.missing',
        detail: [
          `No human approval is recorded for packet ${packetId} at hash ${gap.currentHash}.`,
          'Call record_review_decision with this packetId, decision "approved", and packetHash set to that exact hash.',
          'Approval of any other hash does not count.',
          'The review page is a file:// document and cannot write this decision.',
        ].join(' '),
      };
    case 'rejected':
      return {
        title: 'review.approval.rejected',
        detail: [
          `The recorded review decision for packet ${packetId} hash ${gap.currentHash} is rejected (${gap.recordedAt}).`,
          'Submit stays blocked until record_review_decision stores decision "approved" for this exact hash.',
        ].join(' '),
      };
    case 'mismatch':
      return {
        title: 'review.approval.mismatch',
        detail: [
          `Recorded review approval does not match the current content of packet ${packetId}.`,
          `Current hash is ${gap.currentHash}.`,
          `Recorded hashes: ${gap.recordedHashes.join(', ')}.`,
          'That approval is void. Review the packet again and record a decision for the current hash.',
        ].join(' '),
      };
    default:
      return assertNever(gap, 'approvalManualStep');
  }
}

export function recordReviewDecision(
  manifest: PacketManifest,
  input: { decision: ReviewDecision; packetHash: string },
): RecordedReview {
  if (input.packetHash.length === 0) {
    throw new Error('packetHash is required');
  }
  const recordedAt = new Date().toISOString();
  const record: ReviewDecisionRecord = {
    packetId: manifest.id,
    decision: input.decision,
    packetHash: input.packetHash,
    recordedAt,
  };
  saveReviewDecision(record);
  const decisions = recordedDecisions(manifest.id);
  writeFileSync(
    path.join(packetDir(manifest.id), 'review-decision.json'),
    `${JSON.stringify(
      {
        packetId: manifest.id,
        decisions,
        note: 'A decision counts only for its packetHash. The review page cannot write this file.',
      },
      null,
      2,
    )}\n`,
  );
  const currentPacketHash = packetContentHash(manifest);
  return {
    ...record,
    currentPacketHash,
    matchesCurrent: input.packetHash === currentPacketHash,
  };
}

function recordedDecisions(packetId: string): ReviewDecisionRecord[] {
  const records: ReviewDecisionRecord[] = [];
  for (const row of listReviewDecisions(packetId)) {
    const decision = knownDecision(row.decision);
    if (!decision) {
      continue;
    }
    records.push({
      packetId: row.packetId,
      decision,
      packetHash: row.packetHash,
      recordedAt: row.recordedAt,
    });
  }
  return records;
}

function knownDecision(value: string): ReviewDecision | undefined {
  switch (value) {
    case 'approved':
    case 'rejected':
      return value;
    default:
      return undefined;
  }
}
