export const MONITOR_CAP_MS = 30 * 60 * 1000;
export const POLL_INTERVAL_PROCESSING_MS = 60 * 1000;
export const POLL_INTERVAL_REVIEW_MS = 15 * 60 * 1000;
export const SERVER_ERROR_BACKOFF_MS = 30 * 1000;

export type Clock = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

export function systemClock(): Clock {
  return {
    now: () => Date.now(),
    sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/** ±10%. `random` returns a value in [0, 1]. */
export function applyJitter(ms: number, random: () => number): number {
  const factor = 0.9 + random() * 0.2;
  return Math.max(0, Math.round(ms * factor));
}

export function monitorBudget(waitMs: number | undefined): number {
  if (waitMs === undefined || waitMs <= 0) {
    return 0;
  }
  return Math.min(waitMs, MONITOR_CAP_MS);
}

export function isConfirmTerminal(internal: string): boolean {
  return internal === 'released' || internal === 'rejected' || internal === 'metadata_rejected';
}

export function pollIntervalMs(states: ReadonlyArray<{ internal: string; raw: string }>): number {
  const processing = states.some(
    (state) => state.raw === 'PROCESSING_FOR_APP_STORE' || /processing/i.test(state.raw),
  );
  if (processing) {
    return POLL_INTERVAL_PROCESSING_MS;
  }
  const reviewing = states.some(
    (state) => state.internal === 'submitted' || state.internal === 'in_review',
  );
  if (reviewing) {
    return POLL_INTERVAL_REVIEW_MS;
  }
  return POLL_INTERVAL_PROCESSING_MS;
}

export type LoopState = {
  internal: string;
  raw: string;
  changed: boolean;
  terminal: boolean;
  credentialsNeeded?: boolean;
};

export type LoopSnapshot<T extends LoopState> = {
  states: T[];
  retryAfterMs?: number;
};

export async function runMonitorLoop<T extends LoopState>(input: {
  waitMs: number | undefined;
  alreadyTerminal: boolean;
  poll: () => Promise<LoopSnapshot<T>>;
  clock?: Clock;
  random?: () => number;
}): Promise<LoopSnapshot<T>> {
  const clock = input.clock ?? systemClock();
  const random = input.random ?? Math.random;
  const budget = monitorBudget(input.waitMs);
  const started = clock.now();
  let snapshot = await input.poll();
  if (budget <= 0 || input.alreadyTerminal || blockedOnCredentials(snapshot)) {
    return snapshot;
  }
  while (clock.now() - started < budget) {
    if (snapshot.retryAfterMs === undefined && (statusChanged(snapshot) || allTerminal(snapshot))) {
      return snapshot;
    }
    const remaining = budget - (clock.now() - started);
    if (remaining <= 0) {
      break;
    }
    const delay =
      snapshot.retryAfterMs !== undefined
        ? snapshot.retryAfterMs
        : applyJitter(pollIntervalMs(snapshot.states), random);
    if (delay > remaining) {
      break;
    }
    await clock.sleep(delay);
    if (clock.now() - started >= budget) {
      break;
    }
    snapshot = await input.poll();
    if (blockedOnCredentials(snapshot)) {
      return snapshot;
    }
  }
  return snapshot;
}

function statusChanged<T extends LoopState>(snapshot: LoopSnapshot<T>): boolean {
  return snapshot.states.some((state) => state.changed);
}

function allTerminal<T extends LoopState>(snapshot: LoopSnapshot<T>): boolean {
  return snapshot.states.length > 0 && snapshot.states.every((state) => state.terminal);
}

function blockedOnCredentials<T extends LoopState>(snapshot: LoopSnapshot<T>): boolean {
  return (
    snapshot.states.length > 0 && snapshot.states.every((state) => state.credentialsNeeded === true)
  );
}
