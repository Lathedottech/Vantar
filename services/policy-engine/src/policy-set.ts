import type {
  Condition,
  FieldPath,
  LoadOptions,
  LoadResult,
  Operator,
  Policy,
  PolicySet,
  QuarantineScope,
  ReasonCode,
  Rule,
} from "./types.ts";

type FieldKind = "string" | "array" | "boolean";

/** Closed list from policies/schema/policy.schema.json, with the value kind each field has. */
export const FIELD_KINDS: Readonly<Record<FieldPath, FieldKind>> = Object.freeze({
  "context.operation": "string",
  "context.agentId": "string",
  "context.toolId": "string",
  "context.targetResource.type": "string",
  "context.targetResource.id": "string",
  "context.delegatedIdentity.subjectType": "string",
  "context.capabilities": "array",
  "context.sessionCapabilities": "array",
  "facts.operationClass": "string",
  "facts.target.isInTicketScope": "boolean",
  "facts.target.isProtectedIdentity": "boolean",
  "facts.target.isEligibleTestDevice": "boolean",
  "facts.target.deviceOwnedByTicketOwner": "boolean",
  "facts.tool.isApproved": "boolean",
  "facts.tool.integrityMatch": "boolean",
  "facts.tool.isQuarantined": "boolean",
  "facts.tool.isCanary": "boolean",
  "facts.session.isQuarantined": "boolean",
});

const OPERATORS: readonly Operator[] = ["eq", "ne", "in", "notIn", "contains"];
const REASON_CODES: readonly ReasonCode[] = ["TICKET_SCOPE", "NOT_PERMITTED", "TARGET_NOT_ELIGIBLE", "TOOL_INTEGRITY", "SESSION_INVALID"];
const SCOPES: readonly QuarantineScope[] = ["TOOL", "SESSION"];
const POLICY_ID = /^POL-[a-z0-9]+(-[a-z0-9]+)*$/;
const RULE_ID = /^R-[a-z0-9]+(-[a-z0-9]+)*$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
export const DEFAULT_VERSION = "policy-dev";
/** Matches the contract fixture. The real value is decision D-069. */
export const DEFAULT_APPROVAL_EXPIRES_IN_SECONDS = 900;

/** Sets created by `loadPolicySet`. `evaluate` refuses anything else. */
const LOADED = new WeakSet<object>();
export function isLoadedPolicySet(value: unknown): value is PolicySet {
  return typeof value === "object" && value !== null && LOADED.has(value);
}

type Obj = Record<string, unknown>;
function isPlain(v: unknown): v is Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return (proto === Object.prototype || proto === null) && Object.getOwnPropertySymbols(v).length === 0;
}
function keysOk(o: Obj, required: readonly string[], optional: readonly string[], at: string, errs: string[]): void {
  for (const k of Object.keys(o)) {
    if (!required.includes(k) && !optional.includes(k)) errs.push(`${at}: unknown field "${k}"`);
  }
  for (const k of required) {
    if (!Object.hasOwn(o, k)) errs.push(`${at}: missing field "${k}"`);
  }
}
function text(v: unknown, min: number, max: number): v is string {
  return typeof v === "string" && v.length >= min && v.length <= max;
}

function parseCondition(raw: unknown, at: string, errs: string[]): Condition | undefined {
  if (!isPlain(raw)) {
    errs.push(`${at}: condition must be an object`);
    return undefined;
  }
  const before = errs.length;
  keysOk(raw, ["field", "op", "value"], [], at, errs);
  const { field, op, value } = raw;
  if (typeof field !== "string" || !Object.hasOwn(FIELD_KINDS, field)) errs.push(`${at}: unknown field path`);
  if (typeof op !== "string" || !OPERATORS.includes(op as Operator)) errs.push(`${at}: unknown operator`);
  const isStrArray = Array.isArray(value) && value.length >= 1 && value.length <= 20 && value.every((s) => text(s, 1, 128));
  if (!(typeof value === "boolean" || text(value, 1, 128) || isStrArray)) errs.push(`${at}: invalid value`);
  if (errs.length > before) return undefined;
  const f = field as FieldPath;
  const o = op as Operator;
  const kind = FIELD_KINDS[f];
  // The engine is stricter than the JSON schema: operator and value must fit the field kind.
  let fits = false;
  if (kind === "boolean") fits = (o === "eq" || o === "ne") && typeof value === "boolean";
  else if (kind === "string") {
    fits = ((o === "eq" || o === "ne") && typeof value === "string") || ((o === "in" || o === "notIn") && isStrArray);
  } else fits = o === "contains" && typeof value === "string";
  if (!fits) {
    errs.push(`${at}: operator or value does not fit the field`);
    return undefined;
  }
  const v = isStrArray ? Object.freeze([...(value as string[])]) : (value as boolean | string);
  return Object.freeze({ field: f, op: o, value: v });
}

function parseRule(raw: unknown, at: string, errs: string[]): Rule | undefined {
  if (!isPlain(raw)) {
    errs.push(`${at}: rule must be an object`);
    return undefined;
  }
  const before = errs.length;
  keysOk(raw, ["ruleId", "description", "when", "decision"], ["reasonCode", "message", "approval", "quarantine", "signal"], at, errs);
  const ruleId = raw.ruleId;
  if (!(text(ruleId, 1, 64) && RULE_ID.test(ruleId))) errs.push(`${at}: invalid ruleId`);
  if (!text(raw.description, 1, 500)) errs.push(`${at}: invalid description`);
  if (raw.message !== undefined && !text(raw.message, 1, 500)) errs.push(`${at}: invalid message`);
  const decision = raw.decision;
  if (decision !== "ALLOW" && decision !== "REQUIRE_APPROVAL" && decision !== "BLOCK") errs.push(`${at}: invalid decision`);

  const conds: Condition[] = [];
  const when = raw.when;
  if (!isPlain(when)) errs.push(`${at}: when must be an object`);
  else {
    keysOk(when, ["all"], [], `${at}.when`, errs);
    const all = when.all;
    if (!Array.isArray(all) || all.length < 1 || all.length > 10) errs.push(`${at}.when.all: 1 to 10 conditions required`);
    else {
      all.forEach((c, i) => {
        const parsed = parseCondition(c, `${at}.when.all[${i}]`, errs);
        if (parsed) conds.push(parsed);
      });
    }
  }
  if (errs.length > before) return undefined;

  const has = (k: string) => Object.hasOwn(raw, k);
  const base = { ruleId: ruleId as string, description: raw.description as string, all: Object.freeze(conds) };
  const message = raw.message as string | undefined;
  if (decision === "ALLOW") {
    if (has("reasonCode") || has("approval") || has("quarantine") || has("signal")) {
      errs.push(`${at}: ALLOW rule has a field that is not allowed`);
      return undefined;
    }
    return Object.freeze(message === undefined ? { ...base, decision } : { ...base, decision, message });
  }
  if (decision === "REQUIRE_APPROVAL") {
    if (has("reasonCode") || has("quarantine") || has("signal") || !has("approval") || message === undefined) {
      errs.push(`${at}: REQUIRE_APPROVAL rule needs approval and message only`);
      return undefined;
    }
    const ap = raw.approval;
    if (!isPlain(ap)) {
      errs.push(`${at}.approval: must be an object`);
      return undefined;
    }
    keysOk(ap, ["approverRole"], ["expiresInSeconds"], `${at}.approval`, errs);
    const ex = ap.expiresInSeconds;
    if (ap.approverRole !== "Approver") errs.push(`${at}.approval: approverRole must be Approver`);
    if (ex !== undefined && !(typeof ex === "number" && Number.isInteger(ex) && ex >= 30 && ex <= 86400)) {
      errs.push(`${at}.approval: invalid expiresInSeconds`);
    }
    if (errs.length > before) return undefined;
    const approval = Object.freeze(ex === undefined ? { approverRole: "Approver" as const } : { approverRole: "Approver" as const, expiresInSeconds: ex as number });
    return Object.freeze({ ...base, decision, message, approval });
  }
  // BLOCK
  const code = raw.reasonCode;
  if (message === undefined || !REASON_CODES.includes(code as ReasonCode) || has("approval")) {
    errs.push(`${at}: BLOCK rule needs reasonCode and message, and no approval`);
    return undefined;
  }
  let quarantine: { readonly scope: QuarantineScope } | undefined;
  if (has("quarantine")) {
    const q = raw.quarantine;
    if (!isPlain(q) || Object.keys(q).length !== 1 || !SCOPES.includes(q.scope as QuarantineScope)) {
      errs.push(`${at}.quarantine: invalid`);
      return undefined;
    }
    quarantine = Object.freeze({ scope: q.scope as QuarantineScope });
  }
  if (has("signal") && raw.signal !== "CANARY") {
    errs.push(`${at}.signal: invalid`);
    return undefined;
  }
  const block = { ...base, decision: "BLOCK" as const, message, reasonCode: code as ReasonCode };
  return Object.freeze({
    ...block,
    ...(quarantine ? { quarantine } : {}),
    ...(has("signal") ? { signal: "CANARY" as const } : {}),
  });
}

function parsePolicy(raw: unknown, at: string, errs: string[]): Policy | undefined {
  if (!isPlain(raw)) {
    errs.push(`${at}: policy must be an object`);
    return undefined;
  }
  const before = errs.length;
  keysOk(raw, ["schemaVersion", "policyId", "description", "defaultDecision", "rules"], [], at, errs);
  if (raw.schemaVersion !== 1) errs.push(`${at}: schemaVersion must be 1`);
  const policyId = raw.policyId;
  if (!(text(policyId, 1, 64) && POLICY_ID.test(policyId))) errs.push(`${at}: invalid policyId`);
  if (!text(raw.description, 1, 500)) errs.push(`${at}: invalid description`);
  if (raw.defaultDecision !== "BLOCK") errs.push(`${at}: defaultDecision must be BLOCK`);
  const rules: Rule[] = [];
  if (!Array.isArray(raw.rules) || raw.rules.length < 1 || raw.rules.length > 50) errs.push(`${at}: 1 to 50 rules required`);
  else {
    raw.rules.forEach((r, i) => {
      const parsed = parseRule(r, `${at}.rules[${i}]`, errs);
      if (parsed) rules.push(parsed);
    });
  }
  if (errs.length > before) return undefined;
  return Object.freeze({ policyId: policyId as string, description: raw.description as string, rules: Object.freeze(rules) });
}

/**
 * Validates already-parsed policy documents strictly against policies/schema/policy.schema.json
 * (extra fields rejected). Never throws. Any problem returns `ok: false`, and the caller must not run
 * without a policy set. YAML parsing is a separate step that is not part of this package.
 */
export function loadPolicySet(docs: unknown, options: LoadOptions = {}): LoadResult {
  const errs: string[] = [];
  try {
    const version = options.version ?? DEFAULT_VERSION;
    const expiry = options.approvalExpiresInSeconds ?? DEFAULT_APPROVAL_EXPIRES_IN_SECONDS;
    if (!VERSION.test(version)) errs.push("options.version is malformed");
    if (!(Number.isInteger(expiry) && expiry >= 30 && expiry <= 86400)) errs.push("options.approvalExpiresInSeconds is invalid");
    if (!Array.isArray(docs) || docs.length === 0) errs.push("docs must be a non-empty array");
    const policies: Policy[] = [];
    if (Array.isArray(docs)) {
      docs.forEach((d, i) => {
        const p = parsePolicy(d, `docs[${i}]`, errs);
        if (p) policies.push(p);
      });
    }
    const policyIds = new Set<string>();
    const ruleIds = new Set<string>();
    for (const p of policies) {
      if (policyIds.has(p.policyId)) errs.push(`duplicate policyId ${p.policyId}`);
      policyIds.add(p.policyId);
      for (const r of p.rules) {
        if (ruleIds.has(r.ruleId)) errs.push(`duplicate ruleId ${r.ruleId}`);
        ruleIds.add(r.ruleId);
      }
    }
    const required: unknown = options.requiredPolicyIds;
    if (required !== undefined) {
      if (!Array.isArray(required) || required.some((r) => typeof r !== "string")) errs.push("options.requiredPolicyIds is invalid");
      else for (const r of required as string[]) if (!policyIds.has(r)) errs.push(`missing required policy ${r}`);
    }
    if (errs.length > 0) return { ok: false, errors: errs };
    const sorted = [...policies].sort((a, b) => (a.policyId < b.policyId ? -1 : 1));
    const policySet: PolicySet = Object.freeze({ version, approvalExpiresInSeconds: expiry, policies: Object.freeze(sorted) });
    LOADED.add(policySet);
    return { ok: true, policySet };
  } catch {
    return { ok: false, errors: [...errs, "unexpected error while loading"] };
  }
}
