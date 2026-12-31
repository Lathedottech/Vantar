import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Small JSON Schema (draft-07 subset) interpreter for the contract bundle. Test use only.
 * An unsupported keyword throws, so a schema can never be relaxed by a keyword this file ignores.
 */
const BUNDLE_PATH = join(import.meta.dirname, "..", "..", "..", "packages", "contracts", "schemas", "vantar-contracts.schema.json");
type Json = Record<string, unknown>;
const bundle = JSON.parse(readFileSync(BUNDLE_PATH, "utf8")) as { definitions: Record<string, Json> };

const SUPPORTED = new Set([
  "type", "required", "properties", "additionalProperties", "enum", "const", "pattern", "minimum", "maximum",
  "minLength", "maxLength", "maxItems", "maxProperties", "items", "allOf", "if", "then", "oneOf", "$ref", "format",
]);

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function typeOk(type: string, v: unknown): boolean {
  switch (type) {
    case "object": return isObj(v);
    case "array": return Array.isArray(v);
    case "string": return typeof v === "string";
    case "integer": return typeof v === "number" && Number.isInteger(v);
    case "number": return typeof v === "number";
    case "boolean": return typeof v === "boolean";
    case "null": return v === null;
    default: throw new Error(`unsupported type ${type}`);
  }
}

function check(schema: Json, value: unknown, path: string, errors: string[]): void {
  for (const key of Object.keys(schema)) if (!SUPPORTED.has(key)) throw new Error(`unsupported keyword ${key}`);
  const err = (msg: string): void => void errors.push(`${path}: ${msg}`);
  if (typeof schema.$ref === "string") {
    const name = /^#\/definitions\/(.+)$/.exec(schema.$ref)?.[1];
    const target = name === undefined ? undefined : bundle.definitions[name];
    if (target === undefined) throw new Error(`unresolved ref ${schema.$ref}`);
    check(target, value, path, errors);
  }
  if (typeof schema.type === "string" && !typeOk(schema.type, value)) return err(`not ${schema.type}`);
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) err("const mismatch");
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) err("not in enum");
  if (typeof value === "string") {
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) err("pattern");
    if (typeof schema.minLength === "number" && value.length < schema.minLength) err("too short");
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) err("too long");
    if (schema.format === "date-time" && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)) err("date-time");
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) err("below minimum");
    if (typeof schema.maximum === "number" && value > schema.maximum) err("above maximum");
  }
  if (Array.isArray(value)) {
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) err("too many items");
    if (isObj(schema.items)) value.forEach((item, i) => check(schema.items as Json, item, `${path}[${i}]`, errors));
  }
  if (isObj(value)) {
    const props = isObj(schema.properties) ? schema.properties : {};
    if (Array.isArray(schema.required)) for (const r of schema.required) if (!Object.hasOwn(value, String(r))) err(`missing ${String(r)}`);
    if (typeof schema.maxProperties === "number" && Object.keys(value).length > schema.maxProperties) err("too many properties");
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(props, k)) check(props[k] as Json, v, `${path}.${k}`, errors);
      else if (schema.additionalProperties === false) err(`unexpected ${k}`);
      else if (isObj(schema.additionalProperties)) check(schema.additionalProperties, v, `${path}.${k}`, errors);
    }
  }
  if (Array.isArray(schema.allOf)) for (const s of schema.allOf) check(s as Json, value, path, errors);
  if (isObj(schema.if)) {
    const probe: string[] = [];
    check(schema.if, value, path, probe);
    if (probe.length === 0 && isObj(schema.then)) check(schema.then, value, path, errors);
  }
  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter((s) => {
      const probe: string[] = [];
      check(s as Json, value, path, probe);
      return probe.length === 0;
    }).length;
    if (matches !== 1) err("oneOf");
  }
}

/** Returns the list of violations. Empty means the value satisfies `definitions.<name>`. */
export function validateDefinition(name: string, value: unknown): string[] {
  const def = bundle.definitions[name];
  if (def === undefined) throw new Error(`unknown definition ${name}`);
  const errors: string[] = [];
  check(def, value, "$", errors);
  return errors;
}

