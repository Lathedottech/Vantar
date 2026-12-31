import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isAlias, isMap, isScalar, parseDocument, visit } from "yaml";
import { loadPolicySet } from "./policy-set.ts";
import type { LoadOptions, PolicySet } from "./types.ts";

export const MAX_POLICY_FILE_BYTES = 64 * 1024;
export const MAX_POLICY_FILES = 32;
/** Policies that must be present. A missing file would silently remove BLOCK rules. */
export const REQUIRED_POLICY_IDS: readonly string[] = Object.freeze([
  "POL-ticket-ownership",
  "POL-vip-protection",
  "POL-destructive-actions",
  "POL-tool-integrity",
]);

export type PolicyFileErrorCode = "DIRECTORY_UNREADABLE" | "TOO_MANY_FILES" | "FILE_TOO_LARGE" | "FILE_UNREADABLE" | "YAML_INVALID" | "VALIDATION_FAILED" | "UNEXPECTED_ENTRY";

/** Thrown by `loadPolicyFiles`. The caller must treat it as "no policy set": fail closed. */
export class PolicyFileError extends Error {
  readonly code: PolicyFileErrorCode;
  readonly details: readonly string[];
  constructor(code: PolicyFileErrorCode, message: string, details: readonly string[] = []) {
    super(message);
    this.name = "PolicyFileError";
    this.code = code;
    this.details = details;
  }
}

function parseStrictInner(name: string, source: string): unknown {
  const doc = parseDocument(source, {
    version: "1.2",
    schema: "core",
    uniqueKeys: true,
    merge: false,
    customTags: [],
    strict: true,
    prettyErrors: false,
  });
  if (doc.errors.length > 0 || doc.warnings.length > 0) {
    const all = [...doc.errors, ...doc.warnings].map((e) => `${name}: ${e.code}`);
    throw new PolicyFileError("YAML_INVALID", `Policy file ${name} is not valid YAML`, all);
  }
  let reason: string | undefined;
  visit(doc, {
    Alias() {
      reason = "alias";
      return visit.BREAK;
    },
    Node(_key, node) {
      if (isAlias(node) || (node as { anchor?: string }).anchor !== undefined) reason = "anchor";
      else if ((isMap(node) || isScalar(node)) && node.tag !== undefined && node.tag.startsWith("!")) reason = "custom tag";
      else if (isMap(node) && node.items.some((p) => isScalar(p.key) && p.key.value === "<<")) reason = "merge key";
      return reason === undefined ? undefined : visit.BREAK;
    },
  });
  if (reason !== undefined) throw new PolicyFileError("YAML_INVALID", `Policy file ${name} uses a ${reason}, which is not allowed`, [`${name}: ${reason}`]);
  return doc.toJS({ maxAliasCount: 0 });
}

function parseStrict(name: string, source: string): unknown {
  try {
    return parseStrictInner(name, source);
  } catch (e) {
    if (e instanceof PolicyFileError) throw e;
    // Includes RangeError from deeply nested input.
    throw new PolicyFileError("YAML_INVALID", `Policy file ${name} could not be parsed`, [`${name}: parser error`]);
  }
}

/**
 * Reads every `*.yaml` file directly inside `dir` (no recursion, sorted by name), parses it strictly and
 * validates the set with `loadPolicySet`. The four policies in `REQUIRED_POLICY_IDS` must all be present (override with `options.requiredPolicyIds`, for tests).
 * Any directory entry other than `*.yaml` regular files, `schema/`, `scripts/` and `README.md` is an error.
 * Any problem throws `PolicyFileError`; a partial set is never returned.
 */
export function loadPolicyFiles(dir: string, options: LoadOptions = {}): PolicySet {
  let names: string[];
  try {
    names = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if ((e.name === "schema" || e.name === "scripts") && e.isDirectory()) continue;
      if (e.name === "README.md" && e.isFile()) continue;
      if (e.isFile() && e.name.endsWith(".yaml")) names.push(e.name);
      else throw new PolicyFileError("UNEXPECTED_ENTRY", "Policy directory has an entry that is not a *.yaml file", [e.name]);
    }
    names.sort();
  } catch (e) {
    if (e instanceof PolicyFileError) throw e;
    throw new PolicyFileError("DIRECTORY_UNREADABLE", "Policy directory cannot be read");
  }
  if (names.length > MAX_POLICY_FILES) throw new PolicyFileError("TOO_MANY_FILES", "Too many policy files");
  const docs: unknown[] = [];
  for (const name of names) {
    const path = join(dir, name);
    let text: string;
    try {
      if (statSync(path).size > MAX_POLICY_FILE_BYTES) throw new PolicyFileError("FILE_TOO_LARGE", `Policy file ${name} is too large`);
      const buf = readFileSync(path);
      if (buf.byteLength > MAX_POLICY_FILE_BYTES) throw new PolicyFileError("FILE_TOO_LARGE", `Policy file ${name} is too large`);
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch (e) {
      if (e instanceof PolicyFileError) throw e;
      throw new PolicyFileError("FILE_UNREADABLE", `Policy file ${name} cannot be read`);
    }
    docs.push(parseStrict(name, text));
  }
  const result = loadPolicySet(docs, { ...options, requiredPolicyIds: options.requiredPolicyIds ?? REQUIRED_POLICY_IDS });
  if (!result.ok) throw new PolicyFileError("VALIDATION_FAILED", "Policy files failed validation", result.errors);
  return result.policySet;
}
