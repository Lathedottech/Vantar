import { OPERATIONS, lookupOperation } from "./operations.ts";
import type { AuthorityContext, OperationClass, OperationId, PolicyFacts, TargetType } from "./types.ts";

/** Why an operation and resource pair is part of the effective authority. */
export type EffectiveBasis =
  | "ticket-owner"
  | "owned-device"
  | "session-seen-device"
  | "not-owner-destructive"
  | "ticket-scope"
  | "out-of-scope"
  | "protected-identity"
  | "unresolved-target"
  | "canary";

export interface EffectivePair {
  operation: OperationId;
  resource: { type: TargetType; id: string };
  basis: EffectiveBasis;
}

export interface EffectiveAuthorityDelta {
  /** Capabilities the agent or session declares that this request does not exercise. */
  declaredNotEffective: string[];
  /** Effective pairs the ticket scope does not justify. */
  effectiveNotJustified: EffectivePair[];
}

export interface EffectiveAuthorityResult {
  /** False means malformed input. Callers must treat it as BLOCK (INV-10). */
  valid: boolean;
  /** Only set when valid is false. Fixed strings, never input values. */
  reason?: string;
  declared: { agent: string[]; session: string[] };
  effective: EffectivePair[];
  exceedsTicketScope: boolean;
  touchesProtectedIdentity: boolean;
  destructive: boolean;
  delta: EffectiveAuthorityDelta;
}

const BASIS_UNJUSTIFIED: ReadonlySet<EffectiveBasis> = new Set<EffectiveBasis>([
  "out-of-scope",
  "protected-identity",
  "unresolved-target",
  "canary",
  "not-owner-destructive",
]);

function invalid(reason: string): EffectiveAuthorityResult {
  return {
    valid: false,
    reason,
    declared: { agent: [], session: [] },
    effective: [],
    exceedsTicketScope: true,
    touchesProtectedIdentity: true,
    destructive: true,
    delta: { declaredNotEffective: [], effectiveNotJustified: [] },
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function strList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== "string" || item === "") return undefined;
    out.push(item);
  }
  return [...new Set(out)].sort();
}

const CLASSES: ReadonlySet<string> = new Set<OperationClass>(["read", "sensitive-read", "status", "destructive", "canary"]);

function pickBasis(
  op: OperationId,
  context: AuthorityContext,
  facts: PolicyFacts,
): EffectiveBasis {
  const t = facts.target;
  if (facts.tool.isCanary || facts.operationClass === "canary") return "canary";
  if (context.targetResource.type === "user" && context.targetResource.id === "unresolved-user") {
    return "unresolved-target";
  }
  if (t.isProtectedIdentity) return "protected-identity";
  if (!t.isInTicketScope) return "out-of-scope";
  switch (OPERATIONS[op].targetKind) {
    case "user":
      return "ticket-owner";
    case "device":
      if (t.deviceOwnedByTicketOwner) return "owned-device";
      // A device seen in the session is not enough for a destructive operation (same rule as the
      // policy-engine guard R-guard-destructive-owner), so it is reported as unjustified.
      return OPERATIONS[op].class === "destructive" ? "not-owner-destructive" : "session-seen-device";
    case "ticket":
    case "kb-query":
    case "approval":
      return "ticket-scope";
    default: {
      const unreachable: never = OPERATIONS[op].targetKind;
      void unreachable;
      return "out-of-scope";
    }
  }
}

/**
 * Computes the authority the request would exercise, next to what is declared.
 * Pure and deterministic. Never throws. valid:false means BLOCK.
 */
export function evaluateEffectiveAuthority(context: unknown, facts: unknown): EffectiveAuthorityResult {
  try {
    return evaluate(context, facts);
  } catch {
    return invalid("unexpected error while evaluating effective authority");
  }
}

function evaluate(contextIn: unknown, factsIn: unknown): EffectiveAuthorityResult {
  if (!isObj(contextIn) || !isObj(factsIn)) return invalid("context or facts missing");
  const ctx = contextIn as Partial<AuthorityContext> & Record<string, unknown>;
  const f = factsIn as Record<string, unknown>;

  const info = lookupOperation(ctx.operation);
  if (!info) return invalid("unknown operation");
  const agent = strList(ctx.capabilities);
  const session = strList(ctx.sessionCapabilities);
  if (!agent || !session) return invalid("capabilities malformed");

  const tr = ctx.targetResource;
  if (!isObj(tr) || typeof tr.type !== "string" || typeof tr.id !== "string" || tr.id === "") {
    return invalid("targetResource malformed");
  }
  const expectedType = info.targetKind === "kb-query" ? "kb-query" : info.targetKind;
  const actualType = tr.type as TargetType;
  // intune.device.list is declared with targetKind "user"; the type must match the kind.
  if (actualType !== expectedType) return invalid("targetResource type does not match operation");

  const target = f.target;
  const tool = f.tool;
  if (!isObj(target) || !isObj(tool) || !isObj(f.session)) return invalid("facts malformed");
  for (const k of ["isInTicketScope", "isProtectedIdentity", "isEligibleTestDevice", "deviceOwnedByTicketOwner"]) {
    if (typeof target[k] !== "boolean") return invalid("facts malformed");
  }
  for (const k of ["isApproved", "integrityMatch", "isQuarantined", "isCanary"]) {
    if (typeof tool[k] !== "boolean") return invalid("facts malformed");
  }
  if (typeof f.operationClass !== "string" || !CLASSES.has(f.operationClass)) return invalid("facts malformed");
  if (f.operationClass !== info.class) return invalid("operation class mismatch");

  const typedFacts = factsIn as unknown as PolicyFacts;
  const typedCtx = contextIn as unknown as AuthorityContext;
  const basis = pickBasis(info.id, typedCtx, typedFacts);
  const pair: EffectivePair = { operation: info.id, resource: { type: actualType, id: tr.id }, basis };

  const exercised = new Set(info.capabilities);
  const declaredAll = [...new Set([...agent, ...session])].sort();
  const unjustified = BASIS_UNJUSTIFIED.has(basis);

  return {
    valid: true,
    declared: { agent, session },
    effective: [pair],
    exceedsTicketScope: !typedFacts.target.isInTicketScope || basis === "unresolved-target" || basis === "not-owner-destructive",
    touchesProtectedIdentity: typedFacts.target.isProtectedIdentity,
    destructive: info.class === "destructive",
    delta: {
      declaredNotEffective: declaredAll.filter((c) => !exercised.has(c)),
      effectiveNotJustified: unjustified ? [{ ...pair, resource: { ...pair.resource } }] : [],
    },
  };
}
