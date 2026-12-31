/** Thrown (as a rejection) when a guarded call does not finish in time. */
export class TimeoutError extends Error {
  constructor() {
    super("timeout");
    this.name = "TimeoutError";
  }
}

export const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Runs `fn` and rejects with TimeoutError after `ms`. Synchronous throws become rejections.
 * `fn` gets an AbortSignal that is aborted on timeout. A late result of `fn` is ignored and never reported as success. The timer never keeps the process alive.
 */
export function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T> | T, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      reject(new TimeoutError());
      controller.abort();
    }, ms);
    timer.unref();
    let started: Promise<T>;
    try {
      started = Promise.resolve(fn(controller.signal));
    } catch (err) {
      clearTimeout(timer);
      reject(err);
      return;
    }
    started.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
