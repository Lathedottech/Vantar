import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalHash } from "./canonical-json.ts";
import { assertStrictArgumentSchema, resolveRefs, validateArguments, type JsonSchema } from "./schema.ts";

export const RISK_CLASSES = ["read", "sensitive_read", "destructive"] as const;
export type RiskClass = (typeof RISK_CLASSES)[number];

export type ToolAnnotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

/** The exact object the model sees through MCP `tools/list`, and the input to the definition hash. */
export type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: ToolAnnotations;
  version: number;
};

export type RegisteredTool = {
  /** `name@version`, the `toolId` used in AuthorityContext and audit events. */
  toolId: string;
  name: string;
  version: number;
  operationId: string;
  riskClass: RiskClass;
  definition: ToolDefinition;
  /** Lowercase hex SHA-256 of the canonical JSON of `definition`. Provisional until D-052. */
  definitionHash: string;
};

export type CallCheck =
  | { ok: true; tool: RegisteredTool }
  | { ok: false; code: "UNKNOWN_TOOL" | "INVALID_ARGUMENTS"; errors: string[] };

export type ToolRegistry = {
  readonly serverKey: string;
  readonly manifestVersion: string;
  /** SHA-256 over the canonical list of `{ name, definitionHash }`, sorted by name. */
  readonly manifestHash: string;
  readonly tools: readonly RegisteredTool[];
  get(name: string): RegisteredTool | undefined;
  /** Rejects unknown tools and arguments that do not match the approved schema. */
  checkCall(name: unknown, args: unknown): CallCheck;
};

type ContractsBundle = { definitions: Record<string, unknown> };

const TOOL_NAME = /^[a-z][a-z0-9_]{0,47}$/;
const SERVER_KEY = /^[a-z][a-z0-9]{0,15}$/;
const MANIFEST_KEYS = ["manifestVersion", "serverKey", "status", "tools"];
const ENTRY_KEYS = ["name", "version", "operationId", "riskClass", "argumentsSchema", "description", "annotations"];
const ANNOTATION_KEYS = ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"];
/** Canary operations belong to C-018/A-037 and are never part of the approved manifest. */
const EXCLUDED_OPERATIONS = /^canary\./;

export function loadToolRegistry(manifest: unknown, contracts: ContractsBundle): ToolRegistry {
  const m = asRecord(manifest, "manifest");
  exactKeys(m, MANIFEST_KEYS, "manifest");
  const serverKey = m.serverKey;
  if (typeof serverKey !== "string" || !SERVER_KEY.test(serverKey)) throw new Error("manifest.serverKey is invalid");
  if (typeof m.manifestVersion !== "string" || m.manifestVersion.length === 0) throw new Error("manifest.manifestVersion is invalid");
  if (!Array.isArray(m.tools) || m.tools.length === 0) throw new Error("manifest.tools must be a non-empty array");

  const operationIds = contractEnum(contracts, "OperationId");
  const byName = new Map<string, RegisteredTool>();
  const seenOperations = new Set<string>();

  for (const [index, raw] of m.tools.entries()) {
    const where = `manifest.tools[${index}]`;
    const e = asRecord(raw, where);
    exactKeys(e, ENTRY_KEYS, where);

    const name = e.name;
    if (typeof name !== "string" || !TOOL_NAME.test(name)) throw new Error(`${where}.name is invalid`);
    if (`${serverKey}__${name}`.length > 64) throw new Error(`${where}.name is too long with the server prefix`);
    if (byName.has(name)) throw new Error(`${where}: duplicate tool name ${name}`);

    const version = e.version;
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) throw new Error(`${where}.version must be a positive integer`);

    const operationId = e.operationId;
    if (typeof operationId !== "string" || !operationIds.includes(operationId)) throw new Error(`${where}.operationId is not a contract OperationId`);
    if (EXCLUDED_OPERATIONS.test(operationId)) throw new Error(`${where}: canary operations are not allowed in the approved manifest`);
    if (seenOperations.has(operationId)) throw new Error(`${where}: operationId ${operationId} is mapped twice`);

    const riskClass = e.riskClass;
    if (typeof riskClass !== "string" || !(RISK_CLASSES as readonly string[]).includes(riskClass)) throw new Error(`${where}.riskClass is invalid`);

    const description = e.description;
    if (typeof description !== "string" || description.length < 1 || description.length > 1000 || !/^[\x20-\x7e]+$/.test(description)) {
      throw new Error(`${where}.description must be 1 to 1000 printable ASCII characters`);
    }

    const annotations = parseAnnotations(e.annotations, `${where}.annotations`);
    const destructive = riskClass === "destructive";
    if (annotations.destructiveHint !== destructive || annotations.readOnlyHint === destructive) {
      throw new Error(`${where}.annotations do not match riskClass ${riskClass}`);
    }

    const schemaName = e.argumentsSchema;
    if (typeof schemaName !== "string" || !/^[A-Za-z0-9]+Arguments$/.test(schemaName) || !Object.hasOwn(contracts.definitions, schemaName)) {
      throw new Error(`${where}.argumentsSchema is not a contract *Arguments definition`);
    }
    const inputSchema = resolveRefs(contracts.definitions[schemaName], contracts);
    try {
      assertStrictArgumentSchema(inputSchema);
    } catch (err) {
      throw new Error(`${where}: ${schemaName} is not a strict argument schema: ${(err as Error).message}`);
    }

    const definition: ToolDefinition = { name, description, inputSchema, annotations, version };
    byName.set(name, deepFreeze({
      toolId: `${name}@${version}`,
      name,
      version,
      operationId,
      riskClass: riskClass as RiskClass,
      definition,
      definitionHash: canonicalHash(definition),
    }));
    seenOperations.add(operationId);
  }

  const tools = Object.freeze([...byName.values()]);
  const manifestHash = canonicalHash(
    [...tools].sort((a, b) => (a.name < b.name ? -1 : 1)).map((t) => ({ name: t.name, definitionHash: t.definitionHash })),
  );

  return Object.freeze({
    serverKey,
    manifestVersion: m.manifestVersion,
    manifestHash,
    tools,
    get: (name: string) => byName.get(name),
    checkCall(name: unknown, args: unknown): CallCheck {
      const tool = typeof name === "string" ? byName.get(name) : undefined;
      if (!tool) return { ok: false, code: "UNKNOWN_TOOL", errors: ["unknown tool"] };
      // MCP makes `arguments` optional; only a missing value means "no arguments". null is rejected.
      const result = validateArguments(tool.definition.inputSchema, args === undefined ? {} : args);
      return result.ok ? { ok: true, tool } : { ok: false, code: "INVALID_ARGUMENTS", errors: result.errors };
    },
  });
}

const PACKAGES_DIR = join(import.meta.dirname, "..", "..");
export const DEFAULT_MANIFEST_PATH = join(PACKAGES_DIR, "tool-registry", "manifest", "tools.json");
export const DEFAULT_CONTRACTS_PATH = join(PACKAGES_DIR, "contracts", "schemas", "vantar-contracts.schema.json");

/** Loads the checked-in manifest against the checked-in contracts bundle. Throws on any problem. */
export function loadDefaultToolRegistry(): ToolRegistry {
  const manifest = JSON.parse(readFileSync(DEFAULT_MANIFEST_PATH, "utf8"));
  const contracts = JSON.parse(readFileSync(DEFAULT_CONTRACTS_PATH, "utf8")) as ContractsBundle;
  return loadToolRegistry(manifest, contracts);
}

function parseAnnotations(raw: unknown, where: string): ToolAnnotations {
  const a = asRecord(raw, where);
  exactKeys(a, ANNOTATION_KEYS, where);
  for (const key of ANNOTATION_KEYS) if (typeof a[key] !== "boolean") throw new Error(`${where}.${key} must be a boolean`);
  return a as ToolAnnotations;
}

function contractEnum(contracts: ContractsBundle, name: string): string[] {
  const def = contracts.definitions?.[name] as { enum?: unknown } | undefined;
  if (!def || !Array.isArray(def.enum)) throw new Error(`contracts bundle has no ${name} enum`);
  return def.enum as string[];
}

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${where} must be an object`);
  return value as Record<string, unknown>;
}

function exactKeys(obj: Record<string, unknown>, allowed: string[], where: string): void {
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) throw new Error(`${where}: unexpected field ${key}`);
  for (const key of allowed) if (!Object.hasOwn(obj, key)) throw new Error(`${where}: missing field ${key}`);
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
