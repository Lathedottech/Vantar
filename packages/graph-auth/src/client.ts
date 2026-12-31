import { verifyGrant } from "../../grants/src/index.ts";
import type { ExpectedBinding, RejectReason } from "../../grants/src/index.ts";
import { GraphAuthError, createTokenProvider, isLoopbackHttp, readBoundedText } from "./token-provider.ts";
import { buildGraphUrl } from "./url-guard.ts";
import type { AdapterErrorCode, GraphClientOptions, GraphGetRequest, GraphResult, GraphUpstream } from "./types.ts";

export interface GraphClient {
  /** Verifies the grant, then performs one Graph GET. Never throws; every failure is a GraphResult. */
  get(path: string, request: GraphGetRequest): Promise<GraphResult>;
}

const DEFAULTS = {
  requestTimeoutMs: 10_000,
  maxResponseBytes: 1_048_576,
  maxThrottleRetries: 3,
  maxServerRetries: 2,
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
    default: {
      const _never: never = reason;
      void _never;
      return "GRANT_INVALID";
    }
  }
}

function fail(errorCode: AdapterErrorCode, reason: string, extra?: { upstream?: GraphUpstream; retryAfterSeconds?: number }): GraphResult {
  return { ok: false, errorCode, reason, ...extra };
}

/** Seconds or HTTP date. Returns null when absent or unparseable. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (value === null) return null;
  const v = value.trim();
  if (/^\d{1,9}$/.test(v)) return Number(v);
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.ceil((t - nowMs) / 1000));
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
  const base = new URL(options.endpoints.graphBaseUrl);
  if (base.protocol !== "https:" && !isLoopbackHttp(base)) throw new GraphAuthError("INTERNAL", "BAD_GRAPH_BASE");
  const doFetch = options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const allowed = new Set<string>(options.allowedOperations);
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

  async function authorize(grant: unknown, binding: ExpectedBinding): Promise<GraphResult | null> {
    // Default deny: the operation must be one this registration may serve, then the grant must verify.
    if (typeof binding !== "object" || binding === null || !allowed.has(binding.operation)) {
      return fail("OPERATION_NOT_ALLOWED", "OPERATION_NOT_ALLOWED");
    }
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

  async function once(url: string, token: string): Promise<Attempt> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg.requestTimeoutMs);
    try {
      const res = await doFetch(url, {
        method: "GET",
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
      return ctl.signal.aborted ? { kind: "timeout" } : { kind: "network" };
    } finally {
      clearTimeout(timer);
    }
  }

  async function run(path: string, grant: unknown, binding: ExpectedBinding): Promise<GraphResult> {
    // Path is validated before the grant is consumed (the grant is single-use).
    const url = buildGraphUrl(base, path);
    const refusal = await authorize(grant, binding);
    if (refusal !== null) return refusal;
    let token = await tokens.getToken();
    let refreshed = false;
    let throttleRetries = 0;
    let serverRetries = 0;
    for (let attempt = 1; ; attempt++) {
      const r = await once(url, token);
      if (r.kind !== "response") {
        if (serverRetries < cfg.maxServerRetries) {
          await sleep(cfg.backoffBaseMs * 2 ** serverRetries++);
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
        token = await tokens.refresh(token);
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
        if (serverRetries < cfg.maxServerRetries) {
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
      try {
        return await run(path, request.grant, request.binding);
      } catch (e) {
        // Only fixed codes and reasons leave this function.
        if (e instanceof GraphAuthError) {
          log?.({ level: "error", code: e.reason });
          return fail(e.errorCode, e.reason);
        }
        log?.({ level: "error", code: "UNEXPECTED" });
        return fail("INTERNAL", "UNEXPECTED");
      }
    },
  };
}

