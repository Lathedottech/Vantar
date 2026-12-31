import type { AttemptOutcome, AttemptRecord, AttemptStore, WipeExecutor, WipeExecutorResult } from "./types.ts";

/** In-memory attempt store. begin is atomic because the checks and sets run without awaiting. */
export class InMemoryAttemptStore implements AttemptStore {
  private readonly records = new Map<string, AttemptRecord>();
  private readonly requestIds = new Set<string>();
  private readonly outcomes = new Map<string, AttemptOutcome>();

  begin(record: AttemptRecord): Promise<boolean> {
    if (this.records.has(record.grantId) || this.requestIds.has(record.requestId)) return Promise.resolve(false);
    this.records.set(record.grantId, { ...record });
    this.requestIds.add(record.requestId);
    return Promise.resolve(true);
  }

  finish(grantId: string, outcome: AttemptOutcome): Promise<void> {
    if (this.records.has(grantId)) this.outcomes.set(grantId, outcome);
    return Promise.resolve();
  }

  get(grantId: string): AttemptRecord | undefined {
    return this.records.get(grantId);
  }

  outcomeOf(grantId: string): AttemptOutcome | undefined {
    return this.outcomes.get(grantId);
  }

  get size(): number {
    return this.records.size;
  }
}

export class NotImplementedError extends Error {
  constructor(message = "not implemented") {
    super(message);
    this.name = "NotImplementedError";
  }
}

/** Placeholder for the live path. Live wipe is A-031 and needs team sign-off. */
export const notImplementedWipeExecutor: WipeExecutor = {
  wipe(): Promise<WipeExecutorResult> {
    return Promise.reject(new NotImplementedError("live wipe executor is not implemented"));
  },
};
