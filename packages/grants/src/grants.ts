import { randomBytes, randomUUID } from "node:crypto";
import { canonicalJson, paramsDigest } from "./canonical.ts";
import type {
  Clock,
  ExpectedBinding,
  Grant,
  GrantClaims,
  GrantClaimsInput,
  KeyRing,
  OperationId,
  RejectReason,
  Signer,
  TargetRef,
  TargetType,
  UsedGrantStore,
  VerifyResult,
} from "./types.ts";

export const MAX_GRANT_TTL_SECONDS = 300;
/** Fixed clock-skew leeway for the not-yet-valid and expired checks. Not configurable. */
export const CLOCK_LEEWAY_SECONDS = 2;
/** Domain-separation prefix. The MAC covers this prefix followed by the canonical claims bytes. */
export const GRANT_MAC_DOMAIN = "vantar-grant-v1\0";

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
  "keyId", "grantId", "requestId", "operation", "target", "paramsDigest",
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
    isId(v["keyId"]) &&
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
  return new TextEncoder().encode(GRANT_MAC_DOMAIN + canonicalJson(claims));
}
/** Decodes a base64url signature. Returns null when it does not re-encode to the same string. */
function decodeSignature(s: string): Uint8Array | null {
  const buf = Buffer.from(s, "base64url");
  return buf.toString("base64url") === s ? new Uint8Array(buf) : null;
}

/**
 * Signs grant claims. Throws on invalid input (caller bug). Lifetime is 1..300 seconds;
 * the value comes from configuration (D-069), not from this library.
 */
export async function issueGrant(
  input: GrantClaimsInput,
  signer: Signer,
  clock: Clock,
  ttlSeconds: number,
): Promise<Grant> {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_GRANT_TTL_SECONDS) {
    throw new Error("issueGrant: ttlSeconds out of range");
  }
  const now = clock.now();
  const claims: GrantClaims = {
    keyId: signer.keyId,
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
  const mac = await signer.sign(claimBytes(claims));
  return { claims, signature: Buffer.from(mac).toString("base64url") };
}

function reject(reason: RejectReason): VerifyResult {
  return { ok: false, reason };
}

/** A single signer has `verify`; a key ring has `get`. Anything else, or both, is rejected. */
function resolveSigner(
  grant: unknown,
  given: Signer | KeyRing,
): { readonly signer: Signer } | { readonly reason: RejectReason } {
  const hasVerify = isRecord(given) && typeof (given as { verify?: unknown }).verify === "function";
  const hasGet = isRecord(given) && typeof (given as { get?: unknown }).get === "function";
  if (hasVerify === hasGet) return { reason: "INTERNAL_ERROR" };
  if (hasVerify) return { signer: given as Signer };
  // Unverified read, used only to choose the key. Nothing else is taken from the grant here.
  const claims = isRecord(grant) ? grant["claims"] : undefined;
  const keyId = isRecord(claims) ? claims["keyId"] : undefined;
  if (!isId(keyId)) return { reason: "MALFORMED_GRANT" };
  const chosen = (given as KeyRing).get(keyId);
  if (chosen === undefined) return { reason: "UNKNOWN_KEY_ID" };
  return { signer: chosen };
}

/**
 * Verifies a grant for one call. Never throws; every error path rejects.
 * Pass either one Signer or a KeyRing (rotation). With a key ring, the key is chosen by the keyId read from the
 * still unverified grant, an unknown id is rejected (UNKNOWN_KEY_ID) before anything else is processed, and the
 * chosen signer must still verify the MAC and match claims.keyId.
 * Order: expectation, key selection (key ring only), shape, signature, key id, then lifetime, time window, binding, approval, and last the single-use mark.
 * No claim is used for a decision before the signature has verified.
 */
export async function verifyGrant(
  grant: unknown,
  expected: ExpectedBinding,
  signerOrRing: Signer | KeyRing,
  clock: Clock,
  usedStore: UsedGrantStore,
): Promise<VerifyResult> {
  try {
    if ((expected.paramsDigest === undefined) === (expected.params === undefined)) return reject("INVALID_EXPECTATION");
    const resolved = resolveSigner(grant, signerOrRing);
    if ("reason" in resolved) return reject(resolved.reason);
    const signer = resolved.signer;
    if (!isGrant(grant)) return reject("MALFORMED_GRANT");
    const macBytes = decodeSignature(grant.signature);
    if (macBytes === null) return reject("BAD_SIGNATURE");
    if ((await signer.verify(claimBytes(grant.claims), macBytes)) !== true) return reject("BAD_SIGNATURE");

    const c = grant.claims;
    if (c.keyId !== signer.keyId) return reject("KEY_ID_MISMATCH");
    if (expected.keyId !== undefined && c.keyId !== expected.keyId) return reject("KEY_ID_MISMATCH");
    const now = clock.now();
    const issuedAt = parseTimestamp(c.issuedAt);
    const expiresAt = parseTimestamp(c.expiresAt);
    if (issuedAt === null || expiresAt === null || !Number.isFinite(now)) return reject("MALFORMED_GRANT");
    if (expiresAt <= issuedAt) return reject("MALFORMED_GRANT");
    if (expiresAt - issuedAt > MAX_GRANT_TTL_SECONDS * 1000) return reject("TTL_TOO_LONG");
    const leewayMs = CLOCK_LEEWAY_SECONDS * 1000;
    if (now < issuedAt - leewayMs) return reject("NOT_YET_VALID");
    if (now >= expiresAt + leewayMs) return reject("EXPIRED");

    if (c.requestId !== expected.requestId) return reject("WRONG_REQUEST");
    if (c.operation !== expected.operation) return reject("WRONG_OPERATION");
    if (c.target.type !== expected.target.type || c.target.id !== expected.target.id) return reject("WRONG_TARGET");
    let digest: string;
    if (expected.paramsDigest !== undefined) {
      digest = expected.paramsDigest;
    } else {
      try {
        digest = paramsDigest(expected.params);
      } catch {
        return reject("PARAMS_MISMATCH");
      }
    }
    if (c.paramsDigest !== digest) return reject("PARAMS_MISMATCH");
    if (expected.policyVersion !== undefined && c.policyVersion !== expected.policyVersion) {
      return reject("POLICY_VERSION_MISMATCH");
    }
    if (expected.requireApproval === true && c.approvalId === undefined) return reject("APPROVAL_REQUIRED");
    if (expected.expectedApprovalId !== undefined && c.approvalId !== expected.expectedApprovalId) {
      return reject("APPROVAL_MISMATCH");
    }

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

/** In-memory key ring. Throws on a duplicate key id (caller bug). */
export function createKeyRing(signers: readonly Signer[]): KeyRing {
  const byId = new Map<string, Signer>();
  for (const s of signers) {
    if (byId.has(s.keyId)) throw new Error("createKeyRing: duplicate keyId");
    byId.set(s.keyId, s);
  }
  return { get: (keyId) => byId.get(keyId) };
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
