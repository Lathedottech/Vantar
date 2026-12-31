/**
 * Minimal strict JSON Schema (draft-07 subset) for tool arguments.
 *
 * Only the keywords the contract argument schemas use are supported. Any other
 * keyword makes the schema invalid at load time, so a schema can never relax
 * validation through a keyword this validator would silently ignore.
 * Error messages name the field, never its value (no argument values in logs).
 */

export type JsonSchema = {
  type?: "object" | "string" | "integer";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
};

const ALLOWED_KEYWORDS: Record<string, readonly string[]> = {
  object: ["type", "properties", "required", "additionalProperties"],
  string: ["type", "minLength", "maxLength", "pattern"],
  integer: ["type", "minimum", "maximum"],
};

type RefSource = { definitions: Record<string, unknown> };

/** Returns a copy of `schema` with every local `#/definitions/X` reference inlined. */
export function resolveRefs(schema: unknown, source: RefSource, depth = 0): unknown {
  if (depth > 16) throw new Error("Schema reference depth exceeded");
  if (Array.isArray(schema)) return schema.map((s) => resolveRefs(s, source, depth + 1));
  if (schema === null || typeof schema !== "object") return schema;
  const obj = schema as Record<string, unknown>;
  if ("$ref" in obj) {
    if (Object.keys(obj).length !== 1) throw new Error("$ref must not have sibling keywords");
    const ref = obj.$ref;
    const match = typeof ref === "string" ? /^#\/definitions\/([A-Za-z0-9]+)$/.exec(ref) : null;
    if (!match || !Object.hasOwn(source.definitions, match[1])) throw new Error(`Unresolvable $ref: ${String(ref)}`);
    return resolveRefs(source.definitions[match[1]], source, depth + 1);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = resolveRefs(v, source, depth + 1);
  return out;
}

/** Throws unless the schema is a strict object schema built only from supported keywords. */
export function assertStrictArgumentSchema(schema: unknown): asserts schema is JsonSchema {
  const root = schema as JsonSchema;
  check(root, "$", true);
}

function check(node: unknown, path: string, isRoot: boolean): void {
  if (node === null || typeof node !== "object" || Array.isArray(node)) throw new Error(`${path}: schema must be an object`);
  const s = node as Record<string, unknown>;
  const type = s.type;
  if (typeof type !== "string" || !Object.hasOwn(ALLOWED_KEYWORDS, type)) throw new Error(`${path}: unsupported or missing type`);
  if (isRoot && type !== "object") throw new Error(`${path}: argument schema must be an object`);
  for (const key of Object.keys(s)) {
    if (!ALLOWED_KEYWORDS[type].includes(key)) throw new Error(`${path}: unsupported keyword "${key}"`);
  }
  if (type === "object") {
    if (s.additionalProperties !== false) throw new Error(`${path}: additionalProperties must be false`);
    const props = s.properties;
    if (props === null || typeof props !== "object" || Array.isArray(props)) throw new Error(`${path}: properties must be an object`);
    const required = s.required ?? [];
    if (!Array.isArray(required) || required.some((r) => typeof r !== "string" || !Object.hasOwn(props, r))) {
      throw new Error(`${path}: required must list declared properties`);
    }
    for (const [name, child] of Object.entries(props as Record<string, unknown>)) {
      if ((child as Record<string, unknown>)?.type === "object") throw new Error(`${path}.${name}: nested objects are not allowed`);
      check(child, `${path}.${name}`, false);
    }
  }
  if (type === "string") {
    // Bounded either by maxLength or by an anchored pattern (the contract Id type uses `^...{0,127}$`).
    const anchored = typeof s.pattern === "string" && s.pattern.startsWith("^") && s.pattern.endsWith("$");
    if (typeof s.maxLength !== "number" && !anchored) throw new Error(`${path}: strings must have maxLength or an anchored pattern`);
    if (s.pattern !== undefined) new RegExp(String(s.pattern), "u");
  }
}

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

/** Validates tool arguments against a schema that passed assertStrictArgumentSchema. */
export function validateArguments(schema: JsonSchema, args: unknown): ValidationResult {
  const errors: string[] = [];
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    return { ok: false, errors: ["$: arguments must be an object"] };
  }
  const obj = args as Record<string, unknown>;
  const props = schema.properties ?? {};
  for (const key of Object.keys(obj)) {
    if (!Object.hasOwn(props, key)) errors.push(`$: unknown argument "${safeName(key)}"`);
  }
  for (const key of schema.required ?? []) {
    if (!Object.hasOwn(obj, key)) errors.push(`$.${key}: required`);
  }
  for (const [key, prop] of Object.entries(props)) {
    if (Object.hasOwn(obj, key)) checkValue(prop, obj[key], `$.${key}`, errors);
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

function checkValue(schema: JsonSchema, value: unknown, path: string, errors: string[]): void {
  if (schema.type === "string") {
    if (typeof value !== "string") return void errors.push(`${path}: must be a string`);
    const length = [...value].length;
    if (schema.minLength !== undefined && length < schema.minLength) errors.push(`${path}: too short`);
    if (schema.maxLength !== undefined && length > schema.maxLength) errors.push(`${path}: too long`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(value)) errors.push(`${path}: invalid format`);
  } else if (schema.type === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) return void errors.push(`${path}: must be an integer`);
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum`);
  } else {
    errors.push(`${path}: unsupported type`);
  }
}

/** Echo an unknown key only if it is short and plain, so attacker text is not reflected. */
function safeName(key: string): string {
  return /^[A-Za-z0-9_]{1,64}$/.test(key) ? key : "<invalid name>";
}
