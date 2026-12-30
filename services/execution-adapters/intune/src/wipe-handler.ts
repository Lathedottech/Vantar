import { formatTimestamp, verifyGrant } from "../../../../packages/grants/src/index.ts";
import type { ExpectedBinding, TargetRef } from "../../../../packages/grants/src/index.ts";
import { NotImplementedError, notImplementedWipeExecutor } from "./attempt-store.ts";
import type {
  AdapterErrorCode,
  AdapterResponse,
  AttemptOutcome,
  Mode,
  WipeExecutorResult,
  WipeHandlerDeps,
} from "./types.ts";

export const WIPE_OPERATION = "intune.device.wipe" as const;

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const PARAM_KEYS = ["managedDeviceId", "reason"];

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

export function createWipeHandler(deps: WipeHandlerDeps): WipeHandler {
  const cfg = deps.config;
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
  const configValid = modeValid && policyValid && typeof cfg.tenantId === "string" && cfg.tenantId.length > 0;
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
        params["reason"].length >= 1 &&
        params["reason"].length <= 200;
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

      // 3. Attempt record before acting, in every mode.
      const first = await deps.attempts.begin({
        grantId,
        requestId,
        operation: WIPE_OPERATION,
        managedDeviceId: targetRef.id,
        mode: effectiveMode,
        recordedAt: now(),
      });
      if (!first) return refuse(requestId, "DENIED", "GRANT_INVALID", "ALREADY_ATTEMPTED");

      const fixed = {
        keepEnrollmentData: cfg.wipePolicy.keepEnrollmentData,
        keepUserData: cfg.wipePolicy.keepUserData,
        useProtectedWipe: cfg.wipePolicy.useProtectedWipe,
      };

      if (!liveActive) {
        await deps.attempts.finish(grantId, "DRY_RUN_COMPLETED");
        return {
          requestId,
          status: "OK",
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
      result = await executor.wipe({ managedDeviceId, parameters, idempotencyKey: grantId });
    } catch (e) {
      if (e instanceof NotImplementedError) {
        await markDone(grantId, "LIVE_FAILED");
        return refuse(requestId, "ERROR", "INTERNAL", "LIVE_NOT_IMPLEMENTED");
      }
      // The request may have reached the service. Treat the outcome as unknown.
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

  async function markDone(grantId: string, outcome: AttemptOutcome): Promise<boolean> {
    try {
      await deps.attempts.finish(grantId, outcome);
      return true;
    } catch {
      return false;
    }
  }

  return { handle };
}
