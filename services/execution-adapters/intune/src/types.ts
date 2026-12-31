import type { Clock, Signer, UsedGrantStore } from "../../../../packages/grants/src/index.ts";

/** Mirrors AdapterErrorCode in packages/contracts/schemas/vantar-contracts.schema.json. */
export type AdapterErrorCode =
  | "GRANT_INVALID"
  | "OPERATION_NOT_ALLOWED"
  | "TARGET_MISMATCH"
  | "PRECONDITION_FAILED"
  | "TARGET_NOT_FOUND"
  | "PERMISSION_MISSING"
  | "THROTTLED"
  | "UPSTREAM_UNAVAILABLE"
  | "TIMEOUT_OUTCOME_UNKNOWN"
  | "INVALID_RESPONSE"
  | "INTERNAL";

export type Mode = "live" | "dry-run";

/** Mirrors AdapterResponse in the contract schema (no extra fields). */
export interface AdapterResponse {
  readonly requestId: string;
  readonly status: "OK" | "ACCEPTED" | "DENIED" | "RETRY_LATER" | "ERROR";
  readonly executedAt: string;
  readonly mode: Mode;
  readonly errorCode?: AdapterErrorCode;
  readonly retryAfterSeconds?: number;
  readonly upstream?: { readonly service: "graph"; readonly httpStatus: number; readonly requestId?: string };
  readonly data?: Readonly<Record<string, unknown>>;
}

/** The three wipe parameters fixed by policy (D-039). The caller never supplies them. */
export interface WipePolicyParameters {
  readonly keepEnrollmentData: boolean;
  readonly keepUserData: boolean;
  readonly useProtectedWipe: boolean;
}

/** Device record from the verified registry. Only a `true` test flag makes a device eligible. */
export interface WipeDevice {
  readonly managedDeviceId: string;
  readonly ownerObjectId: string;
  readonly tenantId?: string;
  readonly isTestDevice?: boolean;
}

export interface WipeDeviceRegistry {
  get(managedDeviceId: string): WipeDevice | undefined;
}

/** Server-held lookup of the ticket owner's object id. The AdapterRequest carries no owner field. */
export type TicketOwnerResolver = (ctx: {
  readonly taskId: string;
  readonly sessionId: string;
}) => string | undefined | Promise<string | undefined>;

export interface AttemptRecord {
  readonly grantId: string;
  readonly requestId: string;
  readonly operation: "intune.device.wipe";
  readonly managedDeviceId: string;
  readonly mode: Mode;
  readonly recordedAt: string;
}

export type AttemptOutcome = "DRY_RUN_COMPLETED" | "LIVE_ACCEPTED" | "LIVE_FAILED" | "LIVE_OUTCOME_UNKNOWN";

export interface AttemptStore {
  /**
   * Atomically records the attempt. Resolves false when the grantId or the requestId was already recorded.
   * A durable store MUST implement this as ONE conditional write that fails if either the grantId or the
   * requestId already exists (for example a DynamoDB transaction with attribute_not_exists on both keys).
   * A check followed by a write is not enough: two concurrent calls could both pass.
   */
  begin(record: AttemptRecord): Promise<boolean>;
  finish(grantId: string, outcome: AttemptOutcome): Promise<void>;
}

export interface WipeExecutorCall {
  readonly managedDeviceId: string;
  readonly parameters: WipePolicyParameters;
  /** Same value on every call for one grant. */
  readonly idempotencyKey: string;
  /** Aborted when the handler timeout expires. The handler never resends after an abort. */
  readonly signal: AbortSignal;
}

export type WipeExecutorResult =
  | { readonly kind: "accepted"; readonly httpStatus: number; readonly upstreamRequestId?: string }
  | { readonly kind: "rejected"; readonly errorCode: AdapterErrorCode; readonly httpStatus?: number }
  | { readonly kind: "timeout" };

/** Live path. The Graph POST is not available in graph-auth (GET only), so no implementation ships yet (A-031). */
export interface WipeExecutor {
  wipe(call: WipeExecutorCall): Promise<WipeExecutorResult>;
}

export interface WipeHandlerConfig {
  readonly tenantId: string;
  readonly wipePolicy: WipePolicyParameters;
  /** Default `dry-run`. */
  readonly mode?: Mode;
  /** Default false. Live runs only when this is `true` and `mode` is `"live"`. Never set from a request. */
  readonly liveEnabled?: boolean;
  readonly expectedPolicyVersion?: string;
  /** Timeout for the live executor call in ms. Default 30000. Positive integer up to 600000. */
  readonly executorTimeoutMs?: number;
  /** Timeout for each attempt store call in ms. Default 10000. A timeout fails closed. */
  readonly storeTimeoutMs?: number;
}

export interface WipeHandlerDeps {
  readonly config: WipeHandlerConfig;
  readonly signer: Signer;
  readonly usedGrantStore: UsedGrantStore;
  readonly clock: Clock;
  readonly registry: WipeDeviceRegistry;
  readonly ticketOwner: TicketOwnerResolver;
  readonly attempts: AttemptStore;
  /** Defaults to an executor that throws NotImplementedError. */
  readonly executor?: WipeExecutor;
}
