import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Deps } from "./types.ts";

export const AGENT_TOKEN_PREFIX = "vat_";
export const SESSION_TOKEN_PREFIX = "vst_";

const TOKEN_BODY = /^[A-Za-z0-9_-]{43}$/;

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isWellFormedToken(token: unknown, prefix: string): token is string {
  return (
    typeof token === "string" &&
    token.length === prefix.length + 43 &&
    token.startsWith(prefix) &&
    TOKEN_BODY.test(token.slice(prefix.length))
  );
}

export function newToken(prefix: string, deps: Deps): string {
  return prefix + Buffer.from(deps.random.bytes(32)).toString("base64url");
}

/** Compares two SHA-256 hex strings without early exit on content. */
export function hashesEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export function systemDeps(): Deps {
  return {
    clock: { now: () => Date.now() },
    random: { bytes: (n) => randomBytes(n) },
    ids: { next: (prefix) => `${prefix}-${randomUUID()}` },
  };
}
