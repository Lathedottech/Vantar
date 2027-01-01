import { formatTimestamp, verifyGrant } from "../../../../packages/grants/src/index.ts";
import type { ExpectedBinding, TargetRef } from "../../../../packages/grants/src/index.ts";
import { NotImplementedError, notImplementedWipeExecutor } from "./attempt-store.ts";
import type {
  AdapterErrorCode,
  AdapterResponse,
  AttemptOutcome,
  Mode,
  WipeExecutorResult,
  WipeHandlerConfig,
  WipeHandlerDeps,
} from "./types.ts";

export const WIPE_OPERATION = "intune.device.wipe" as const;

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
/** DeviceWipeArguments: exactly managedDeviceId and reason. Wipe flags are policy-fixed, never caller-supplied. */
const PARAM_KEYS = ["managedDeviceId", "reason"] as const;
const REASON_MIN = 1;
const REASON_MAX = 200;
const DEFAULT_EXECUTOR_TIMEOUT_MS = 30_000;
const DEFAULT_STORE_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 600_000;

class HandlerTimeoutError extends Error {
  constructor() {
    super("timeout");
    this.name = "HandlerTimeoutError";
  }
}

function validTimeout(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_TIMEOUT_MS;
}

/** Rejects with HandlerTimeoutError after `ms` and aborts the signal. The timer is always cleared. */
async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new HandlerTimeoutError());
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface WipeHandler {
  /** Never throws. Every failure is a contract-shaped response with a fixed token and no argument values. */
  handle(request: unknown): Promise<AdapterResponse>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isId(v: unknown): v is string {
  return typeof v === "string" && ID.test(v);
}

/** Copy and freeze the config (and its wipePolicy). Invalid shapes are kept as they are and fail validation. */
function snapshotConfig(src: unknown): WipeHandlerConfig {
  const c = isRecord(src) ? src : {};
  const p = isRecord(c["wipePolicy"]) ? c["wipePolicy"] : {};
  const wipePolicy = Object.freeze({ ...p });
  return Object.freeze({ ...c, wipePolicy }) as unknown as WipeHandlerConfig;
}

export function createWipeHandler(deps: WipeHandlerDeps): WipeHandler {
  // Later mutation of the object the caller passed cannot change anything below.
  const cfg = snapshotConfig(deps.config);
  const requestedMode: unknown = cfg.mode ?? "dry-run";
  const modeValid = requestedMode === "dry-run" || requestedMode === "live";
  const liveRequested = requestedMode === "live";
  const liveActive = liveRequested && cfg.liveEnabled === true;
  const effectiveMode: Mode = liveActive ? "live" : "dry-run";
  const policy = cfg.wipePolicy as unknown;
  const policyValid =
    isRecord(policy) &&
    Object.keys(policy).length === 3 &&
    typeof policy["keepEnrollmentData"] === "boolean" &&
    typeof policy["keepUserData"] === "boolean" &&
    typeof policy["useProtectedWipe"] === "boolean";
  const executorTimeoutMs: unknown = cfg.executorTimeoutMs ?? DEFAULT_EXECUTOR_TIMEOUT_MS;
  const storeTimeoutMs: unknown = cfg.storeTimeoutMs ?? DEFAULT_STORE_TIMEOUT_MS;
  const timeoutsValid = validTimeout(storeTimeoutMs) && (!liveActive || validTimeout(executorTimeoutMs));
  const configValid =
    modeValid && policyValid && timeoutsValid && typeof cfg.tenantId === "string" && cfg.tenantId.length > 0;
  const execMs = executorTimeoutMs as number;
  const storeMs = storeTimeoutMs as number;
  const executor = deps.executor ?? notImplementedWipeExecutor;

  function now(): string {
    return formatTimestamp(deps.clock.now());
  }

  function refuse(
    requestId: string,
    status: "DENIED" | "ERROR",
    errorCode: AdapterErrorCode,
    token: string,
  ): AdapterResponse {
    let executedAt: string;
    try {
      executedAt = now();
    } catch {
      executedAt = new Date(0).toISOString();
    }
    return { requestId, status, executedAt, mode: effectiveMode, errorCode, data: { refusal: token } };
  }

  async function handle(request: unknown): Promise<AdapterResponse> {
    let requestId = "unknown";
    try {
      if (!isRecord(request)) return refuse(requestId, "DENIED", "GRANT_INVALID", "MALFORMED_REQUEST");
      if (isId(request["requestId"])) requestId = request["requestId"];
      else return refuse(requestId, "DENIED", "GRANT_INVALID", "MALFORMED_REQUEST");

      // Configuration problems refuse before any grant is consumed.
      if (!configValid) return refuse(requestId, "ERROR", "INTERNAL", "CONFIG_INVALID");
      if (liveRequested && !liveActive) return refuse(requestId, "DENIED", "PRECONDITION_FAILED", "LIVE_NOT_ENABLED");
      if (liveActive && deps.executor === undefined) return refuse(requestId, "ERROR", "INTERNAL", "NO_EXECUTOR");

      if (request["operation"] !== WIPE_OPERATION) {
        return refuse(requestId, "DENIED", "OPERATION_NOT_ALLOWED", "OPERATION_NOT_ALLOWED");
      }
      const target = request["target"];
      const params = request["params"];
      const context = request["context"];
      if (!isRecord(target) || !isId(target["id"]) || typeof target["type"] !== "string") {
        return refuse(requestId, "DENIED", "GRANT_INVALID", "MALFORMED_REQUEST");
      }
      if (target["type"] !== "device") return refuse(requestId, "DENIED", "TARGET_MISMATCH", "TARGET_NOT_DEVICE");
      if (!isRecord(params) || !isRecord(context) || !isId(context["taskId"]) || !isId(context["sessionId"])) {
        return refuse(requestId, "DENIED", "GRANT_INVALID", "MALFORMED_REQUEST");
      }
      const targetRef: TargetRef = { type: "device", id: target["id"] };

      // 1. Grant first, with the exact binding. A successful verify consumes the grant (single use).
      const binding: ExpectedBinding = {
        requestId,
        operation: WIPE_OPERATION,
        target: targetRef,
        params,
        requireApproval: true,
        ...(cfg.expectedPolicyVersion === undefined ? {} : { policyVersion: cfg.expectedPolicyVersion }),
      };
      const verified = await verifyGrant(request["grant"], binding, deps.signer, deps.clock, deps.usedGrantStore);
      if (!verified.ok) return refuse(requestId, "DENIED", "GRANT_INVALID", "GRANT_REJECTED");
      const grantId = verified.claims.grantId;

      // 2. Preconditions. No Graph call and no side effect happen before all of them hold.
      const keys = Object.keys(params);
      const paramsFixed =
        keys.length === PARAM_KEYS.length &&
        PARAM_KEYS.every((k) => keys.includes(k)) &&
        typeof params["reason"] === "string" &&
        params["reason"].length >= REASON_MIN &&
        params["reason"].length <= REASON_MAX;
      if (!paramsFixed) return refuse(requestId, "DENIED", "PRECONDITION_FAILED", "PARAMS_NOT_POLICY_FIXED");
      if (params["managedDeviceId"] !== targetRef.id) {
        return refuse(requestId, "DENIED", "TARGET_MISMATCH", "TARGET_PARAM_MISMATCH");
      }
      const device = deps.registry.get(targetRef.id);
      if (device === undefined || device.managedDeviceId !== targetRef.id) {
        return refuse(requestId, "DENIED", "TARGET_NOT_FOUND", "DEVICE_NOT_IN_REGISTRY");
      }
      if (device.isTestDevice !== true) return refuse(requestId, "DENIED", "PRECONDITION_FAILED", "NOT_TEST_DEVICE");
      if (device.tenantId === undefined || device.tenantId !== cfg.tenantId) {
        return refuse(requestId, "DENIED", "PRECONDITION_FAILED", "TENANT_MISMATCH");
      }
      const owner = await deps.ticketOwner({ taskId: context["taskId"], sessionId: context["sessionId"] });
      if (owner === undefined || owner !== device.ownerObjectId) {
        return refuse(requestId, "DENIED", "PRECONDITION_FAILED", "OWNER_MISMATCH");
      }

      // 3. Attempt record before acting, in every mode. A store timeout throws and fails closed.
      const first = await withTimeout(storeMs, () =>
        deps.attempts.begin({
          grantId,
          requestId,
          operation: WIPE_OPERATION,
          managedDeviceId: targetRef.id,
          mode: effectiveMode,
          recordedAt: now(),
        }),
      );
      if (!first) return refuse(requestId, "DENIED", "GRANT_INVALID", "ALREADY_ATTEMPTED");

      const fixed = {
        keepEnrollmentData: cfg.wipePolicy.keepEnrollmentData,
        keepUserData: cfg.wipePolicy.keepUserData,
        useProtectedWipe: cfg.wipePolicy.useProtectedWipe,
      };
      if (!liveActive) {
        // Dry-run executed nothing, so a failed attempt update fails closed with an error (as before).
        const attemptUpdated = await markDone(grantId, "DRY_RUN_COMPLETED");
        if (!attemptUpdated) return refuse(requestId, "ERROR", "INTERNAL", "INTERNAL");
        return {
          requestId,
          status: "ACCEPTED",
          executedAt: now(),
          mode: "dry-run",
          data: {
            simulated: true,
            notice: "Dry run. No request was sent and no device was wiped.",
            plannedAction: { operation: WIPE_OPERATION, managedDeviceId: targetRef.id, parameters: fixed },
          },
        };
      }
      return await runLive(requestId, grantId, targetRef.id, fixed);
    } catch {
      return refuse(requestId, "ERROR", "INTERNAL", "INTERNAL");
    }
  }

  /** Live path. One executor call per grant. A timeout is never retried. */
  async function runLive(
    requestId: string,
    grantId: string,
    managedDeviceId: string,
    parameters: { keepEnrollmentData: boolean; keepUserData: boolean; useProtectedWipe: boolean },
  ): Promise<AdapterResponse> {
    let result: WipeExecutorResult;
    try {
      result = await withTimeout(execMs, (signal) =>
        executor.wipe({ managedDeviceId, parameters, idempotencyKey: grantId, signal }),
      );
    } catch (e) {
      if (e instanceof NotImplementedError) {
        await markDone(grantId, "LIVE_FAILED");
        return refuse(requestId, "ERROR", "INTERNAL", "LIVE_NOT_IMPLEMENTED");
      }
      // Timeout or thrown error. The request may have reached the service, so the outcome is unknown.
      await markDone(grantId, "LIVE_OUTCOME_UNKNOWN");
      return unknownOutcome(requestId);
    }
    switch (result.kind) {
      case "accepted": {
        const attemptUpdated = await markDone(grantId, "LIVE_ACCEPTED");
        return {
          requestId,
          status: "ACCEPTED",
          executedAt: now(),
          mode: "live",
          upstream: {
            service: "graph",
            httpStatus: result.httpStatus,
            ...(result.upstreamRequestId === undefined ? {} : { requestId: result.upstreamRequestId }),
          },
          ...(attemptUpdated ? {} : { data: { attemptUpdate: "FAILED" } }),
        };
      }
      case "rejected":
        await markDone(grantId, "LIVE_FAILED");
        return {
          requestId,
          status: "ERROR",
          executedAt: now(),
          mode: "live",
          errorCode: result.errorCode,
          ...(result.httpStatus === undefined ? {} : { upstream: { service: "graph", httpStatus: result.httpStatus } }),
        };
      case "timeout":
        await markDone(grantId, "LIVE_OUTCOME_UNKNOWN");
        return unknownOutcome(requestId);
      default: {
        const _never: never = result;
        void _never;
        await markDone(grantId, "LIVE_OUTCOME_UNKNOWN");
        return unknownOutcome(requestId);
      }
    }
  }

  function unknownOutcome(requestId: string): AdapterResponse {
    return {
      requestId,
      status: "ERROR",
      executedAt: now(),
      mode: "live",
      errorCode: "TIMEOUT_OUTCOME_UNKNOWN",
      data: { refusal: "OUTCOME_UNKNOWN_NOT_RESENT" },
    };
  }

  /** Records the outcome. Returns false on a store error or timeout. Never throws. */
  async function markDone(grantId: string, outcome: AttemptOutcome): Promise<boolean> {
    try {
      await withTimeout(storeMs, () => deps.attempts.finish(grantId, outcome));
      return true;
    } catch {
      return false;
    }
  }

  return { handle };
}
