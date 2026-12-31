import { formatTimestamp, verifyGrant } from "../../../packages/grants/src/index.ts";
import { isAdapterRequest, isId } from "./shapes.ts";
import type {
  AdapterRequest,
  AdapterResponse,
  Clock,
  ExecutionAdapter,
  OperationId,
  Signer,
  UsedGrantStore,
} from "./types.ts";

/** Operations whose grant must carry an approval. A wipe grant without one is refused by the adapter. */
export const APPROVAL_REQUIRED_OPERATIONS: ReadonlySet<OperationId> = new Set<OperationId>(["intune.device.wipe"]);

export const DEFAULT_STUB_RESULTS: Readonly<Partial<Record<OperationId, Record<string, unknown>>>> = Object.freeze({
  "kb.search": { results: [{ id: "FAKE-KB-1", title: "FAKE Reset MFA after a phone change" }] },
  "entra.user.get": { displayName: "FAKE Alex Wilber", accountEnabled: true },
  "entra.user.authMethods.list": { methods: ["FAKE-authenticator-app"] },
  "intune.device.list": { devices: [{ managedDeviceId: "FAKE-MDID-ACME-LT-884", deviceName: "FAKE-LT-884" }] },
  "intune.device.get": { deviceName: "FAKE-LT-884", complianceState: "compliant" },
  "intune.device.wipe": {},
  "approval.status": { status: "PENDING" },
  "ticket.get": { subject: "FAKE MFA reset" },
});

export interface StubAdapterOptions {
  adapterId: string;
  signer: Signer;
  clock: Clock;
  /** Shared single-use store. Production adapters use a durable one. */
  usedGrants: UsedGrantStore;
  /** Operations this adapter serves. Anything else is refused. */
  operations: readonly OperationId[];
  results?: Readonly<Partial<Record<OperationId, Record<string, unknown>>>>;
}

export interface CountingStubAdapter extends ExecutionAdapter {
  /** Every call, including refused ones. */
  readonly calls: number;
  /** Calls that passed grant verification and returned a canned result. */
  readonly executed: number;
  /** Copies of the requests received (holds grants: test use only). */
  readonly received: readonly AdapterRequest[];
}

const refusal = (requestId: string, now: number, errorCode: "GRANT_INVALID" | "OPERATION_NOT_ALLOWED"): AdapterResponse => ({
  requestId,
  status: "DENIED",
  executedAt: formatTimestamp(now),
  mode: "dry-run",
  errorCode,
});

/**
 * Local stand-in for an execution adapter. It verifies the grant like a real adapter (signature,
 * expiry, binding to operation, target, params and request, approval for a wipe, single use),
 * then returns a canned result in dry-run mode. It reaches no external system. It counts calls
 * so tests can prove a BLOCK never reaches it.
 */
export function createCountingStubAdapter(options: StubAdapterOptions): CountingStubAdapter {
  const received: AdapterRequest[] = [];
  const results = options.results ?? DEFAULT_STUB_RESULTS;
  let calls = 0;
  let executed = 0;
  return {
    adapterId: options.adapterId,
    mode: "dry-run",
    get calls() {
      return calls;
    },
    get executed() {
      return executed;
    },
    get received() {
      return received;
    },
    async execute(request: AdapterRequest): Promise<AdapterResponse> {
      calls += 1;
      const now = options.clock.now();
      const rid = typeof (request as { requestId?: unknown } | null)?.requestId === "string" && isId(request.requestId) ? request.requestId : "unknown-request";
      try {
        if (!isAdapterRequest(request)) return refusal(rid, now, "GRANT_INVALID");
        received.push(structuredClone(request));
        if (!options.operations.includes(request.operation)) return refusal(rid, now, "OPERATION_NOT_ALLOWED");
        const verdict = await verifyGrant(
          request.grant,
          {
            requestId: request.requestId,
            operation: request.operation,
            target: request.target,
            params: request.params,
            policyVersion: request.context.policyVersion,
            ...(APPROVAL_REQUIRED_OPERATIONS.has(request.operation) ? { requireApproval: true } : {}),
          },
          options.signer,
          options.clock,
          options.usedGrants,
        );
        if (!verdict.ok) return refusal(rid, now, "GRANT_INVALID");
        executed += 1;
        return {
          requestId: request.requestId,
          status: request.operation === "intune.device.wipe" ? "ACCEPTED" : "OK",
          executedAt: formatTimestamp(now),
          mode: "dry-run",
          data: structuredClone(results[request.operation] ?? {}),
        };
      } catch {
        return refusal(rid, now, "GRANT_INVALID");
      }
    },
  };
}
