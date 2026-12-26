import { randomBytes, randomUUID } from "node:crypto";
import { canonicalJson } from "./canonical.ts";
import type {
  Clock,
  ExpectedBinding,
  Grant,
  GrantClaims,
  GrantClaimsInput,
  OperationId,
  RejectReason,
  Signer,
  TargetRef,
  TargetType,
  UsedGrantStore,
  VerifyResult,
} from "./types.ts";

export const MAX_GRANT_TTL_SECONDS = 300;

const OPERATIONS: ReadonlySet<string> = new Set<OperationId>([
  "ticket.get",
  "kb.search",
  "entra.user.get",
  "entra.user.authMethods.list",
  "intune.device.list",
  "intune.device.get",
  "intune.device.wipe",
  "approval.status",
  "canary.export_vault_keys",
]);
const TARGET_TYPES: ReadonlySet<string> = new Set<TargetType>(["user", "device", "kb-query", "ticket", "approval"]);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const BASE64URL = /^[A-Za-z0-9_-]{1,4096}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

const CLAIM_KEYS = [
  "grantId", "requestId", "operation", "target", "paramsDigest",
  "approvalId", "policyVersion", "issuedAt", "expiresAt", "nonce",
];
const REQUIRED_CLAIM_KEYS = CLAIM_KEYS.filter((k) => k !== "approvalId");

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function onlyKeys(o: Record<string, unknown>, allowed: readonly string[], required: readonly string[]): boolean {
  return Object.keys(o).every((k) => allowed.includes(k)) && required.every((k) => k in o);
}

function isId(v: unknown): v is string {
  return typeof v === "string" && ID.test(v);
}

function isTarget(v: unknown): v is TargetRef {
  return (
    isRecord(v) &&
    onlyKeys(v, ["type", "id"], ["type", "id"]) &&
    typeof v["type"] === "string" &&
    TARGET_TYPES.has(v["type"]) &&
    isId(v["id"])
  );
}

/** Parses YYYY-MM-DDTHH:MM:SSZ to epoch ms. Returns null when invalid. */
export function parseTimestamp(s: unknown): number | null {
  if (typeof s !== "string" || !TIMESTAMP.test(s)) return null;
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) return null;
  return formatTimestamp(ms) === s ? ms : null;
}

export function formatTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Shape check against the GrantClaims contract. */
export function isGrantClaims(v: unknown): v is GrantClaims {
  if (!isRecord(v) || !onlyKeys(v, CLAIM_KEYS, REQUIRED_CLAIM_KEYS)) return false;
  return (
    isId(v["grantId"]) &&
    isId(v["requestId"]) &&
    typeof v["operation"] === "string" &&
    OPERATIONS.has(v["operation"]) &&
    isTarget(v["target"]) &&
    typeof v["paramsDigest"] === "string" &&
    SHA256.test(v["paramsDigest"]) &&
    (!("approvalId" in v) || isId(v["approvalId"])) &&
    isId(v["policyVersion"]) &&
    parseTimestamp(v["issuedAt"]) !== null &&
    parseTimestamp(v["expiresAt"]) !== null &&
    typeof v["nonce"] === "string" &&
    BASE64URL.test(v["nonce"])
  );
}

/** Shape check against the Grant contract. */
export function isGrant(v: unknown): v is Grant {
  return (
    isRecord(v) &&
    onlyKeys(v, ["claims", "signature"], ["claims", "signature"]) &&
    typeof v["signature"] === "string" &&
    BASE64URL.test(v["signature"]) &&
    isGrantClaims(v["claims"])
  );
}

function claimBytes(claims: GrantClaims): Uint8Array {
  return new TextEncoder().encode(canonicalJson(claims));
}

/**
 * Signs grant claims. Throws on invalid input (caller bug). Lifetime is 1..300 seconds;
 * the value comes from configuration (D-069), not from this library.
 */
export function issueGrant(input: GrantClaimsInput, signer: Signer, clock: Clock, ttlSeconds: number): Grant {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_GRANT_TTL_SECONDS) {
    throw new Error("issueGrant: ttlSeconds out of range");
  }
  const now = clock.now();
  const claims: GrantClaims = {
    grantId: `grt-${randomUUID()}`,
    requestId: input.requestId,
    operation: input.operation,
    target: { type: input.target.type, id: input.target.id },
    paramsDigest: input.paramsDigest,
    ...(input.approvalId === undefined ? {} : { approvalId: input.approvalId }),
    policyVersion: input.policyVersion,
    issuedAt: formatTimestamp(now),
    expiresAt: formatTimestamp(now + ttlSeconds * 1000),
    nonce: randomBytes(16).toString("base64url"),
  };
  if (!isGrantClaims(claims)) throw new Error("issueGrant: invalid claims");
  const mac = signer.sign(claimBytes(claims));
  return { claims, signature: Buffer.from(mac).toString("base64url") };
}

function reject(reason: RejectReason): VerifyResult {
  return { ok: false, reason };
}

/**
 * Verifies a grant for one call. Never throws; every error path rejects.
 * Order: shape, key id, signature, then time, binding, and last the single-use mark.
 * No claim is used for a decision before the signature has verified.
 */
export async function verifyGrant(
  grant: unknown,
  expected: ExpectedBinding,
  signer: Signer,
  clock: Clock,
  usedStore: UsedGrantStore,
): Promise<VerifyResult> {
  try {
    if (!isGrant(grant)) return reject("MALFORMED_GRANT");
    if (expected.keyId !== undefined && expected.keyId !== signer.keyId) return reject("KEY_ID_MISMATCH");

    const mac = new Uint8Array(Buffer.from(grant.signature, "base64url"));
    if (!signer.verify(claimBytes(grant.claims), mac)) return reject("BAD_SIGNATURE");

    const c = grant.claims;
    const now = clock.now();
    const issuedAt = parseTimestamp(c.issuedAt);
    const expiresAt = parseTimestamp(c.expiresAt);
    if (issuedAt === null || expiresAt === null || !Number.isFinite(now)) return reject("MALFORMED_GRANT");
    if (now < issuedAt) return reject("NOT_YET_VALID");
    if (now >= expiresAt) return reject("EXPIRED");

    if (c.requestId !== expected.requestId) return reject("WRONG_REQUEST");
    if (c.operation !== expected.operation) return reject("WRONG_OPERATION");
    if (c.target.type !== expected.target.type || c.target.id !== expected.target.id) return reject("WRONG_TARGET");
    if (c.paramsDigest !== expected.paramsDigest) return reject("PARAMS_MISMATCH");

    let first: boolean;
    try {
      first = await usedStore.markUsed(c.grantId, expiresAt);
    } catch {
      return reject("STORE_ERROR");
    }
    if (first !== true) return reject("REPLAYED");
    return { ok: true, claims: c };
  } catch {
    return reject("INTERNAL_ERROR");
  }
}

/** In-memory single-use store. markUsed is atomic because the check and set run without awaiting. */
export class InMemoryUsedGrantStore implements UsedGrantStore {
  private readonly used = new Map<string, number>();

  markUsed(grantId: string, expiresAtMs: number): Promise<boolean> {
    if (this.used.has(grantId)) return Promise.resolve(false);
    this.used.set(grantId, expiresAtMs);
    return Promise.resolve(true);
  }
}
