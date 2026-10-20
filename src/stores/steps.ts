import { listSubmitSteps, type StoredSubmitStep, saveSubmitStep } from '../db.js';
import type { Store } from '../domain.js';

export type ExecutedStep = {
  store: Store;
  operation: string;
  resourceId: string;
  at: string;
};

export type ManualStep = { title: string; detail: string };

export type StepBook = {
  packetId: string;
  store: Store;
  known: Map<string, StoredSubmitStep>;
  executed: ExecutedStep[];
  now: () => Date;
};

export function loadBook(packetId: string, store: Store, now: () => Date): StepBook {
  const known = new Map<string, StoredSubmitStep>();
  for (const step of listSubmitSteps(packetId, store)) {
    known.set(step.operation, step);
  }
  return { packetId, store, known, executed: [], now };
}

export function recall(book: StepBook, operation: string): StoredSubmitStep | undefined {
  const found = book.known.get(operation);
  if (!found) {
    return undefined;
  }
  if (!book.executed.some((item) => item.operation === operation)) {
    book.executed.push({
      store: book.store,
      operation,
      resourceId: found.resourceId,
      at: found.createdAt,
    });
  }
  return found;
}

export function remember(
  book: StepBook,
  operation: string,
  resourceId: string,
  detail?: unknown,
): StoredSubmitStep {
  const saved = saveSubmitStep({
    packetId: book.packetId,
    store: book.store,
    operation,
    resourceId,
    detail,
    createdAt: book.now().toISOString(),
  });
  book.known.set(operation, saved);
  book.executed.push({
    store: book.store,
    operation,
    resourceId,
    at: saved.createdAt,
  });
  return saved;
}

export function remoteIdsFrom(book: StepBook): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const step of book.known.values()) {
    ids[step.operation] = step.resourceId;
  }
  return ids;
}
