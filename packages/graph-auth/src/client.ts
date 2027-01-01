import { verifyGrant } from "../../grants/src/index.ts";
import type { ExpectedBinding, RejectReason } from "../../grants/src/index.ts";
import { GraphAuthError, createTokenProvider, isLoopbackHttp, readBoundedText } from "./token-provider.ts";
import { buildGraphUrl } from "./url-guard.ts";
import type { AdapterErrorCode, GraphClientOptions, OperationPathBuilder, GraphGetRequest, GraphResult, GraphUpstream } from "./types.ts";

export interface GraphClient {
  /** Verifies the grant, then performs one Graph GET. Never throws; every failure is a GraphResult. */
  get(path: string, request: GraphGetRequest): Promise<GraphResult>;
}

const DEFAULTS = {
  requestTimeoutMs: 10_000,
  maxResponseBytes: 1_048_576,
  maxThrottleRetries: 3,
  maxNetworkRetries: 2,
  maxServerRetries: 2,
  overallTimeoutMs: 60_000,
  maxRetryAfterSeconds: 30,
  backoffBaseMs: 250,
};

function grantRefusalCode(reason: RejectReason): AdapterErrorCode {
  switch (reason) {
    case "WRONG_OPERATION":
      return "OPERATION_NOT_ALLOWED";
    case "WRONG_TARGET":
      return "TARGET_MISMATCH";
    case "STORE_ERROR":
    case "INTERNAL_ERROR":
    case "INVALID_EXPECTATION":
      return "INTERNAL";
    case "MALFORMED_GRANT":
    case "BAD_SIGNATURE":
    case "NOT_YET_VALID":
    case "EXPIRED":
    case "TTL_TOO_LONG":
    case "WRONG_REQUEST":
    case "PARAMS_MISMATCH":
    case "POLICY_VERSION_MISMATCH":
    case "APPROVAL_REQUIRED":
    case "APPROVAL_MISMATCH":
    case "REPLAYED":
      return "GRANT_INVALID";
    default:
      // Any other or future reject reason (for example KEY_ID_MISMATCH and UNKNOWN_KEY_ID from the
      // A-004 key ring) is a grant refusal: fail closed.
      return "GRANT_INVALID";
  }
}

function fail(errorCode: AdapterErrorCode, reason: string, extra?: { upstream?: GraphUpstream; retryAfterSeconds?: number }): GraphResult {
  return { ok: false, errorCode, reason, ...extra };
}

const HTTP_DATE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
/** Digits (seconds) or an HTTP date. Returns null when absent or anything else; a past date gives 0. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (value === null) return null;
  const v = value.trim();
  if (/^\d{1,9}$/.test(v)) return Number(v);
  if (!HTTP_DATE.test(v)) return null;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.ceil((t - nowMs) / 1000));
}
function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  const reason = (): unknown => (signal.reason instanceof GraphAuthError ? signal.reason : new GraphAuthError("TIMEOUT_OUTCOME_UNKNOWN", "DEADLINE_EXCEEDED"));
  if (signal.aborted) {
    p.catch(() => undefined);
    return Promise.reject(reason());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(reason());
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

export function createGraphClient(options: GraphClientOptions): GraphClient {
  const cfg = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof typeof DEFAULTS)[]) {
    const v = options[k];
    if (v !== undefined) {
      if (!Number.isFinite(v) || v < 0) throw new GraphAuthError("INTERNAL", "BAD_OPTION");
      cfg[k] = v;
    }
  }
  const method = options.requestMethod ?? "GET";
  if (!/^[A-Z]{3,7}$/.test(method)) throw new GraphAuthError("INTERNAL", "BAD_OPTION");
  const mayRetry = (options.retryableMethods ?? ["GET"]).includes(method);
  const base = new URL(options.endpoints.graphBaseUrl);
  if (base.protocol !== "https:" && !isLoopbackHttp(base)) throw new GraphAuthError("INTERNAL", "BAD_GRAPH_BASE");
  const doFetch = options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const sleepFn =
    options.sleep ??
    ((ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        signal?.addEventListener("abort", () => {
          clearTimeout(t);
          resolve();
        }, { once: true });
      }));
  const allowed = new Set<string>(options.allowedOperations);
  const builders = new Map<string, OperationPathBuilder>();
  for (const op of options.allowedOperations) {
    const b = Object.hasOwn(options.operations ?? {}, op) ? options.operations[op] : undefined;
    if (b === undefined || typeof b.buildPath !== "function") throw new GraphAuthError("INTERNAL", "MISSING_PATH_BUILDER");
    builders.set(op, b);
  }
  const log = options.log;
  const tokens = createTokenProvider({
    tenantId: options.tenantId,
    clientId: options.clientId,
    credentials: options.credentials,
    clock: options.clock,
    fetch: doFetch,
    timeoutMs: cfg.requestTimeoutMs,
    ...(options.random === undefined ? {} : { random: options.random }),
    ...(log === undefined ? {} : { log }),
    endpoints: options.endpoints,
  });

  /** Default deny: the operation must be allowed, and the path must be exactly what its builder derives from the binding. */
  function checkPath(path: string, binding: ExpectedBinding): GraphResult | null {
    if (typeof binding !== "object" || binding === null || !allowed.has(binding.operation)) {
      return fail("OPERATION_NOT_ALLOWED", "OPERATION_NOT_ALLOWED");
    }
    let expected: unknown;
    try {
      expected = (builders.get(binding.operation) as OperationPathBuilder).buildPath(binding);
    } catch {
      return fail("INTERNAL", "PATH_BUILDER_FAILED");
    }
    if (typeof expected !== "string" || path !== expected) return fail("TARGET_MISMATCH", "PATH_NOT_BOUND_TO_GRANT");
    return null;
  }
  async function authorize(grant: unknown, binding: ExpectedBinding): Promise<GraphResult | null> {
    const v = await verifyGrant(grant, binding, options.signer, options.clock, options.usedGrantStore);
    if (!v.ok) {
      log?.({ level: "warn", code: `GRANT_REFUSED_${v.reason}` });
      return fail(grantRefusalCode(v.reason), `GRANT_${v.reason}`);
    }
    return null;
  }

  type Attempt =
    | { kind: "response"; status: number; retryAfter: string | null; text: string | null; upstream: GraphUpstream }
    | { kind: "timeout" }
    | { kind: "network" };

  async function once(url: string, token: string, overall: AbortSignal): Promise<Attempt> {
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, cfg.requestTimeoutMs);
    const onOverall = (): void => ctl.abort();
    overall.addEventListener("abort", onOverall, { once: true });
    if (overall.aborted) ctl.abort();
    try {
      const res = await doFetch(url, {
        method,
        redirect: "manual",
        signal: ctl.signal,
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      });
      const rid = res.headers.get("request-id");
      const upstream: GraphUpstream = {
        service: "graph",
        httpStatus: res.status,
        ...(rid !== null && /^[A-Za-z0-9-]{1,64}$/.test(rid) ? { requestId: rid } : {}),
      };
      let text: string | null = "";
      if (res.status === 200) text = await readBoundedText(res, cfg.maxResponseBytes);
      else await res.body?.cancel().catch(() => undefined);
      return { kind: "response", status: res.status, retryAfter: res.headers.get("retry-after"), text, upstream };
    } catch {
      if (overall.aborted) throw overall.reason instanceof GraphAuthError ? overall.reason : new GraphAuthError("TIMEOUT_OUTCOME_UNKNOWN", "DEADLINE_EXCEEDED");
      return timedOut ? { kind: "timeout" } : { kind: "network" };
    } finally {
      clearTimeout(timer);
      overall.removeEventListener("abort", onOverall);
    }
  }

  async function run(path: string, grant: unknown, binding: ExpectedBinding, overall: AbortSignal): Promise<GraphResult> {
    const sleep = (ms: number): Promise<void> => raceAbort(sleepFn(ms, overall), overall);
    // Path checks run before the grant is consumed (the grant is single-use).
    const pathRefusal = checkPath(path, binding);
    if (pathRefusal !== null) return pathRefusal;
    const url = buildGraphUrl(base, path);
    const refusal = await raceAbort(authorize(grant, binding), overall);
    if (refusal !== null) return refusal;
    let token = await raceAbort(tokens.getToken(), overall);
    let refreshed = false;
    let throttleRetries = 0;
    let serverRetries = 0;
    let networkRetries = 0;
    for (let attempt = 1; ; attempt++) {
      const r = await once(url, token, overall);
      if (r.kind !== "response") {
        // A non-retryable method may already have been executed upstream: never resend it.
        if (mayRetry && networkRetries < cfg.maxNetworkRetries) {
          await sleep(cfg.backoffBaseMs * 2 ** networkRetries++);
          continue;
        }
        return r.kind === "timeout" ? fail("TIMEOUT_OUTCOME_UNKNOWN", "TIMEOUT") : fail("UPSTREAM_UNAVAILABLE", "NETWORK_ERROR");
      }
      const s = r.status;
      if (s === 200) {
        if (r.text === null) return fail("INVALID_RESPONSE", "RESPONSE_TOO_LARGE", { upstream: r.upstream });
        try {
          return { ok: true, status: 200, data: JSON.parse(r.text) as unknown, upstream: r.upstream };
        } catch {
          return fail("INVALID_RESPONSE", "RESPONSE_NOT_JSON", { upstream: r.upstream });
        }
      }
      if (s === 401) {
        if (refreshed) return fail("PERMISSION_MISSING", "UNAUTHORIZED_AFTER_REFRESH", { upstream: r.upstream });
        refreshed = true;
        token = await raceAbort(tokens.refresh(token), overall);
        continue;
      }
      if (s === 403) return fail("PERMISSION_MISSING", "FORBIDDEN", { upstream: r.upstream });
      if (s === 404) return fail("TARGET_NOT_FOUND", "NOT_FOUND", { upstream: r.upstream });
      if (s === 429) {
        const wait = parseRetryAfter(r.retryAfter, options.clock.now()) ?? Math.ceil((cfg.backoffBaseMs * 2 ** throttleRetries) / 1000);
        if (wait > cfg.maxRetryAfterSeconds || throttleRetries >= cfg.maxThrottleRetries) {
          return fail("THROTTLED", wait > cfg.maxRetryAfterSeconds ? "RETRY_AFTER_TOO_LONG" : "RETRIES_EXHAUSTED", {
            upstream: r.upstream,
            retryAfterSeconds: Math.min(wait, 86400),
          });
        }
        throttleRetries++;
        log?.({ level: "info", code: "THROTTLED_WAIT", httpStatus: 429, attempt });
        await sleep(wait * 1000);
        continue;
      }
      if (s >= 500) {
        if (mayRetry && serverRetries < cfg.maxServerRetries) {
          await sleep(cfg.backoffBaseMs * 2 ** serverRetries++);
          continue;
        }
        return fail("UPSTREAM_UNAVAILABLE", "UPSTREAM_5XX", { upstream: r.upstream });
      }
      // 3xx (redirects are never followed with a bearer token) and other 4xx.
      return fail(s >= 300 && s < 400 ? "INVALID_RESPONSE" : "PRECONDITION_FAILED", `HTTP_${s}`, { upstream: r.upstream });
    }
  }

  return {
    async get(path, request) {
      const overall = new AbortController();
      const timer = setTimeout(() => overall.abort(new GraphAuthError("TIMEOUT_OUTCOME_UNKNOWN", "DEADLINE_EXCEEDED")), cfg.overallTimeoutMs);
      const external = request?.signal;
      const onExternal = (): void => overall.abort(new GraphAuthError("TIMEOUT_OUTCOME_UNKNOWN", "CALLER_ABORTED"));
      try {
        if (external !== undefined) {
          if (external.aborted) onExternal();
          else external.addEventListener("abort", onExternal, { once: true });
        }
        return await run(path, request.grant, request.binding, overall.signal);
      } catch (e) {
        // Only fixed codes and reasons leave this function.
        if (e instanceof GraphAuthError) {
          log?.({ level: "error", code: e.reason });
          return fail(e.errorCode, e.reason);
        }
        log?.({ level: "error", code: "UNEXPECTED" });
        return fail("INTERNAL", "UNEXPECTED");
      } finally {
        clearTimeout(timer);
        external?.removeEventListener("abort", onExternal);
      }
    },
  };
}

