export type OperationId =
  | "ticket.get"
  | "kb.search"
  | "entra.user.get"
  | "entra.user.authMethods.list"
  | "intune.device.list"
  | "intune.device.get"
  | "intune.device.wipe"
  | "approval.status"
  | "canary.export_vault_keys";

export type TargetType = "user" | "device" | "kb-query" | "ticket" | "approval";

export interface TargetRef {
  readonly type: TargetType;
  readonly id: string;
}

/** Mirrors GrantClaims in packages/contracts/schemas/vantar-contracts.schema.json. */
export interface GrantClaims {
  readonly grantId: string;
  readonly requestId: string;
  readonly operation: OperationId;
  readonly target: TargetRef;
  readonly paramsDigest: string;
  readonly approvalId?: string;
  readonly policyVersion: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly nonce: string;
}

/** Mirrors Grant in the contract schema. `signature` is base64url of the MAC. */
export interface Grant {
  readonly claims: GrantClaims;
  readonly signature: string;
}

/** What the caller supplies. grantId, nonce, issuedAt and expiresAt are set by issueGrant. */
export interface GrantClaimsInput {
  readonly requestId: string;
  readonly operation: OperationId;
  readonly target: TargetRef;
  readonly paramsDigest: string;
  readonly approvalId?: string;
  readonly policyVersion: string;
}

/** What the adapter (or gateway) expects for the call in hand. */
export interface ExpectedBinding {
  readonly requestId: string;
  readonly operation: OperationId;
  readonly target: TargetRef;
  readonly paramsDigest: string;
  /** When set, must equal signer.keyId. The contract has no keyId claim, so this is checked outside the grant. */
  readonly keyId?: string;
}

export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
}

export interface Signer {
  readonly keyId: string;
  sign(bytes: Uint8Array): Uint8Array;
  /** Constant-time check. Returns false on any mismatch. */
  verify(bytes: Uint8Array, mac: Uint8Array): boolean;
}

export interface UsedGrantStore {
  /**
   * Atomically records grantId as used. Resolves true for the first caller, false for every later one.
   * `expiresAtMs` lets a persistent store expire the record (TTL attribute).
   */
  markUsed(grantId: string, expiresAtMs: number): Promise<boolean>;
}

export type RejectReason =
  | "MALFORMED_GRANT"
  | "KEY_ID_MISMATCH"
  | "BAD_SIGNATURE"
  | "NOT_YET_VALID"
  | "EXPIRED"
  | "WRONG_REQUEST"
  | "WRONG_OPERATION"
  | "WRONG_TARGET"
  | "PARAMS_MISMATCH"
  | "REPLAYED"
  | "STORE_ERROR"
  | "INTERNAL_ERROR";

export type VerifyResult =
  | { readonly ok: true; readonly claims: GrantClaims }
  | { readonly ok: false; readonly reason: RejectReason };
