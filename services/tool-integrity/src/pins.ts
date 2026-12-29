import { canonicalHash } from "../../../packages/tool-registry/src/canonical-json.ts";
import { SHA256_HEX } from "./hash.ts";

export const PIN_SCHEMA_VERSION = 1;
const TOOL_ID = /^([a-z][a-z0-9_]{0,47})@([1-9][0-9]{0,8})$/;

export type PinEntry = { toolId: string; definitionHash: string };
export type PinArtifact = {
  schemaVersion: 1;
  manifestVersion: string;
  /** Hash over the sorted `{ name, definitionHash }` list, same rule as the C-014 registry. */
  manifestHash: string;
  tools: PinEntry[];
};

/** Approved hashes by toolId. Empty when the artifact failed validation, so nothing is approved. */
export type PinSet = {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly manifestHash: string | undefined;
  get(toolId: string): string | undefined;
};

export const EMPTY_PINS: PinSet = Object.freeze({
  ok: false,
  errors: Object.freeze(["no pin artifact loaded"]),
  manifestHash: undefined,
  get: () => undefined,
});

function failed(errors: string[]): PinSet {
  return Object.freeze({ ok: false, errors: Object.freeze(errors), manifestHash: undefined, get: () => undefined });
}

/** Minimal shape of a C-014 registry that the pin builder reads. */
export type RegistryLike = {
  manifestVersion: string;
  manifestHash: string;
  tools: readonly { toolId: string; definitionHash: string }[];
};

/** Produces the artifact from the C-014 registry. Used by the generate script only. */
export function buildPinArtifact(registry: RegistryLike): PinArtifact {
  return {
    schemaVersion: PIN_SCHEMA_VERSION,
    manifestVersion: registry.manifestVersion,
    manifestHash: registry.manifestHash,
    tools: registry.tools.map((t) => ({ toolId: t.toolId, definitionHash: t.definitionHash })),
  };
}

function manifestHashOf(tools: PinEntry[]): string {
  const rows = tools.map((t) => ({ name: t.toolId.split("@")[0]!, definitionHash: t.definitionHash }));
  rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return canonicalHash(rows);
}

/**
 * Loads and validates a pin artifact. Any problem (shape, unknown field, bad id or hash,
 * duplicate toolId or name, manifestHash mismatch) gives a PinSet that approves nothing.
 * Never throws and never echoes values.
 */
export function loadPins(raw: unknown): PinSet {
  try {
    return validate(raw);
  } catch {
    return failed(["unexpected error while loading pins"]);
  }
}

function validate(raw: unknown): PinSet {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return failed(["artifact must be an object"]);
  const a = raw as Record<string, unknown>;
  const keys = Object.keys(a).sort().join(",");
  if (keys !== "manifestHash,manifestVersion,schemaVersion,tools") return failed(["artifact fields are not exactly the expected set"]);
  if (a.schemaVersion !== PIN_SCHEMA_VERSION) return failed(["unsupported schemaVersion"]);
  if (typeof a.manifestVersion !== "string" || a.manifestVersion === "") return failed(["manifestVersion invalid"]);
  if (typeof a.manifestHash !== "string" || !SHA256_HEX.test(a.manifestHash)) return failed(["manifestHash invalid"]);
  if (!Array.isArray(a.tools) || a.tools.length === 0) return failed(["tools must be a non-empty array"]);
  const byId = new Map<string, string>();
  const names = new Set<string>();
  const entries: PinEntry[] = [];
  for (const [i, t] of a.tools.entries()) {
    if (t === null || typeof t !== "object" || Array.isArray(t)) return failed([`tools[${i}] must be an object`]);
    const e = t as Record<string, unknown>;
    if (Object.keys(e).sort().join(",") !== "definitionHash,toolId") return failed([`tools[${i}] fields are not exactly the expected set`]);
    const m = typeof e.toolId === "string" ? TOOL_ID.exec(e.toolId) : null;
    if (!m) return failed([`tools[${i}].toolId invalid`]);
    if (typeof e.definitionHash !== "string" || !SHA256_HEX.test(e.definitionHash)) return failed([`tools[${i}].definitionHash invalid`]);
    if (byId.has(e.toolId as string) || names.has(m[1]!)) return failed([`tools[${i}] duplicates an earlier tool`]);
    byId.set(e.toolId as string, e.definitionHash);
    names.add(m[1]!);
    entries.push({ toolId: e.toolId as string, definitionHash: e.definitionHash });
  }
  if (manifestHashOf(entries) !== a.manifestHash) return failed(["manifestHash does not match the tool list"]);
  return Object.freeze({
    ok: true,
    errors: Object.freeze([]),
    manifestHash: a.manifestHash,
    get: (toolId: string) => (typeof toolId === "string" ? byId.get(toolId) : undefined),
  });
}
