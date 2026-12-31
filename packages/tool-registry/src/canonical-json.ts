import { createHash } from "node:crypto";

/**
 * Canonical JSON, same rules as packages/contracts/scripts/canonical-json.ps1:
 * keys sorted ordinally at every level, no whitespace, arrays keep order,
 * integers only, ASCII strings only (RFC 8785 subset).
 *
 * Provisional until D-052 (hash canonicalization) is decided by Team A.
 * Anything outside the subset throws, so a hash is never computed over an
 * ambiguous form.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") {
    for (let i = 0; i < value.length; i++) {
      if (value.charCodeAt(i) > 126) throw new Error("Non-ASCII string not supported by canonical JSON");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("Only safe integers are supported by canonical JSON");
    return String(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((v) => canonicalJson(v)).join(",") + "]";
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return "{" + keys.map((k) => canonicalJson(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
  }
  throw new Error(`Unsupported value in canonical JSON: ${typeof value}`);
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function canonicalHash(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}
