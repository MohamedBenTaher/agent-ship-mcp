import { assertNever, type InternalStatus, type Store } from '../domain.js';
import { loadSnapshot } from '../snapshot.js';

const APPLE_MAP: Record<string, InternalStatus> = {
  WAITING_FOR_REVIEW: 'submitted',
  READY_FOR_REVIEW: 'submitted',
  IN_REVIEW: 'in_review',
  REJECTED: 'rejected',
  INVALID_BINARY: 'rejected',
  METADATA_REJECTED: 'metadata_rejected',
  PENDING_DEVELOPER_RELEASE: 'approved',
  PENDING_APPLE_RELEASE: 'approved',
  PROCESSING_FOR_APP_STORE: 'approved',
  READY_FOR_SALE: 'released',
  DEVELOPER_REJECTED: 'needs_human',
};

export function mapAppleState(raw: string): InternalStatus {
  const snapshot = loadSnapshot();
  if (!snapshot.apple.version_states.items.includes(raw)) {
    return 'unknown';
  }
  return APPLE_MAP[raw] ?? 'unknown';
}

export function mapGoogleState(
  raw: string,
  known: ReadonlySet<string> = new Set(),
): InternalStatus {
  if (!known.has(raw)) {
    return 'unknown';
  }
  return 'unknown';
}

export function mapStoreState(store: Store, raw: string): InternalStatus {
  if (store === 'apple') {
    return mapAppleState(raw);
  }
  if (store === 'google') {
    return mapGoogleState(raw);
  }
  return assertNever(store, 'mapStoreState');
}

const EDGES: Record<InternalStatus, InternalStatus[]> = {
  sealed: ['needs_human', 'submitting'],
  needs_human: ['sealed', 'submitting'],
  submitting: ['submitted', 'failed_retryable', 'needs_human'],
  failed_retryable: ['submitting'],
  submitted: ['in_review', 'unknown', 'rejected', 'metadata_rejected', 'approved'],
  in_review: ['rejected', 'metadata_rejected', 'approved', 'unknown'],
  rejected: ['rescue_draft'],
  metadata_rejected: ['rescue_draft'],
  rescue_draft: ['sealed'],
  approved: ['released'],
  released: [],
  unknown: [
    'submitted',
    'in_review',
    'rejected',
    'metadata_rejected',
    'approved',
    'released',
    'needs_human',
  ],
};

export function canTransition(from: InternalStatus, to: InternalStatus): boolean {
  if (from === to) {
    return true;
  }
  return EDGES[from].includes(to);
}

export function transition(from: InternalStatus, to: InternalStatus): InternalStatus {
  if (!canTransition(from, to)) {
    return from;
  }
  return to;
}

export function isTerminal(status: InternalStatus): boolean {
  switch (status) {
    case 'released':
    case 'rejected':
    case 'metadata_rejected':
    case 'needs_human':
      return true;
    case 'sealed':
    case 'submitting':
    case 'submitted':
    case 'in_review':
    case 'approved':
    case 'failed_retryable':
    case 'unknown':
    case 'rescue_draft':
      return false;
    default:
      return assertNever(status, 'isTerminal');
  }
}

export function launchKitAllowed(status: InternalStatus): boolean {
  return status === 'approved' || status === 'released';
}
