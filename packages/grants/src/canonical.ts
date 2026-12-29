import { createHash } from "node:crypto";

/**
 * Canonical JSON, RFC 8785 subset used across Vantar: keys sorted ordinally at every level,
 * no whitespace, arrays keep order, integers only, ASCII strings only. Anything else throws.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      return canonicalString(value);
    case "number":
      if (!Number.isSafeInteger(value)) throw new Error("canonical: only safe integers are supported");
      return Object.is(value, -0) ? "0" : String(value);
    case "object":
      break;
    default:
      throw new Error("canonical: unsupported type");
  }
  if (Array.isArray(value)) {
    return "[" + value.map((v) => canonicalJson(v)).join(",") + "]";
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new Error("canonical: unsupported object");
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + keys.map((k) => canonicalString(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

function canonicalString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += '\\"';
    else if (c === 0x5c) out += "\\\\";
    else if (c === 8) out += "\\b";
    else if (c === 9) out += "\\t";
    else if (c === 10) out += "\\n";
    else if (c === 12) out += "\\f";
    else if (c === 13) out += "\\r";
    else if (c < 32) out += "\\u" + c.toString(16).padStart(4, "0");
    else if (c > 126) throw new Error("canonical: non-ASCII string not supported");
    else out += s[i];
  }
  return out + '"';
}

/** Lowercase hex SHA-256 of the UTF-8 canonical JSON of `params`. */
export function paramsDigest(params: unknown): string {
  return createHash("sha256").update(canonicalJson(params), "utf8").digest("hex");
}
