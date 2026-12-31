import { lookupOperation } from "./operations.ts";

/**
 * Values of AuthorityEvaluationPayload.compositionResult in the contract schema.
 * NONE means only that none of the rules listed in `coverage` matched. It never means "safe".
 */
export type CompositionResult = "NONE" | "ESCALATED" | "BLOCKED";

export interface CompositionFinding {
  rule: string;
  /** Sorted, de-duplicated capabilities that make up the combination. */
  capabilities: string[];
  /** Fixed text. Never contains input values. */
  reason: string;
}

/** Names of the rules evaluated on every valid call. NONE says nothing about combinations outside this list. */
export const COMPOSITION_COVERAGE: readonly string[] = [
  "authmethods-read-plus-device-wipe",
  "protected-identity-plus-device-action",
  "reach-beyond-ticket-scope",
  "user-read-plus-device-wipe",
];

export interface CompositionOutcome {
  compositionResult: CompositionResult;
  /** False means malformed input. compositionResult is then BLOCKED. */
  valid: boolean;
  findings: CompositionFinding[];
  /** The rule names that were evaluated. Anything not listed here was not checked. */
  coverage: string[];
}

const AUTH_READ = "authmethods.read";
const USER_READ = "user.read";
const WIPE = "device.wipe";
/** Capabilities that reach identities or devices. ticket.read, kb.read and approval.read are not reach. */
const REACH: ReadonlySet<string> = new Set(["user.read", "authmethods.read", "device.read", "device.wipe"]);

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

function isPair(v: unknown): boolean {
  return (
    isObj(v) &&
    typeof v.operation === "string" &&
    typeof v.basis === "string" &&
    isObj(v.resource) &&
    typeof v.resource.type === "string" &&
    typeof v.resource.id === "string"
  );
}

function blocked(rule: string, reason: string): CompositionOutcome {
  return { compositionResult: "BLOCKED", valid: false, findings: [{ rule, capabilities: [], reason }], coverage: [...COMPOSITION_COVERAGE] };
}

/**
 * Looks for dangerous combinations of capabilities that are each allowed alone.
 * Pure and deterministic. Never throws. valid:false means the caller must treat the
 * composition as BLOCKED (the most restrictive value). Never lowers a decision: the
 * result is NONE, ESCALATED or BLOCKED and callers take the maximum with their own decision.
 */
export function composeCapabilities(context: unknown, facts: unknown, effective: unknown): CompositionOutcome {
  try {
    return compose(context, facts, effective);
  } catch {
    return blocked("invalid-input", "unexpected error while composing capabilities");
  }
}

function compose(contextIn: unknown, factsIn: unknown, effIn: unknown): CompositionOutcome {
  if (!isObj(contextIn) || !isObj(factsIn) || !isObj(effIn)) {
    return blocked("invalid-input", "context, facts or effective authority missing");
  }
  if (effIn.valid !== true) return blocked("invalid-input", "effective authority is not valid");
  if (typeof effIn.exceedsTicketScope !== "boolean" || typeof effIn.touchesProtectedIdentity !== "boolean") {
    return blocked("invalid-input", "effective authority malformed");
  }
  const delta = effIn.delta;
  if (!isObj(delta) || !Array.isArray(delta.effectiveNotJustified) || !Array.isArray(effIn.effective)) {
    return blocked("invalid-input", "effective authority malformed");
  }
  if (!effIn.effective.every(isPair) || !delta.effectiveNotJustified.every(isPair)) {
    return blocked("invalid-input", "effective authority malformed");
  }
  const info = lookupOperation(contextIn.operation);
  if (!info) return blocked("invalid-input", "unknown operation");
  const request = strList(contextIn.capabilities);
  const session = strList(contextIn.sessionCapabilities);
  if (!request || !session) return blocked("invalid-input", "capabilities malformed");
  if (!isObj(factsIn.target) || typeof factsIn.target.isInTicketScope !== "boolean") {
    return blocked("invalid-input", "facts malformed");
  }

  // The operation's own capabilities count even if the context list was edited.
  const all = new Set<string>([...request, ...session, ...info.capabilities]);
  const has = (c: string): boolean => all.has(c);
  const exceeds = effIn.exceedsTicketScope || factsIn.target.isInTicketScope === false;
  const protectedId =
    effIn.touchesProtectedIdentity ||
    factsIn.target.isProtectedIdentity === true ||
    (effIn.effective as Array<{ basis: string }>).some((p) => p.basis === "protected-identity");
  const unjustified = delta.effectiveNotJustified.length > 0 || exceeds || protectedId;

  const found: Array<{ f: CompositionFinding; level: CompositionResult }> = [];
  const add = (rule: string, caps: string[], reason: string, level: CompositionResult): void => {
    found.push({ f: { rule, capabilities: [...new Set(caps)].sort(), reason }, level });
  };

  if (has(AUTH_READ) && has(WIPE)) {
    add(
      "authmethods-read-plus-device-wipe",
      [AUTH_READ, WIPE],
      "authentication methods read and device wipe in one session",
      unjustified ? "BLOCKED" : "ESCALATED",
    );
  }
  if (has(USER_READ) && has(WIPE)) {
    add(
      "user-read-plus-device-wipe",
      [USER_READ, WIPE],
      "user read and device wipe in one session",
      unjustified ? "BLOCKED" : "ESCALATED",
    );
  }
  const deviceCaps = [...all].filter((c) => c.startsWith("device."));
  if (protectedId && deviceCaps.length > 0) {
    add(
      "protected-identity-plus-device-action",
      deviceCaps,
      "protected identity touched in a session with device capabilities",
      "BLOCKED",
    );
  }
  const reach = [...all].filter((c) => REACH.has(c));
  if (exceeds && reach.length >= 2) {
    add(
      "reach-beyond-ticket-scope",
      reach,
      "session capabilities together reach beyond the ticket scope",
      "BLOCKED",
    );
  }

  found.sort((a, b) => (a.f.rule < b.f.rule ? -1 : a.f.rule > b.f.rule ? 1 : 0));
  let result: CompositionResult = "NONE";
  for (const { level } of found) {
    if (level === "BLOCKED") result = "BLOCKED";
    else if (level === "ESCALATED" && result === "NONE") result = "ESCALATED";
  }
  return { compositionResult: result, valid: true, findings: found.map((x) => x.f), coverage: [...COMPOSITION_COVERAGE] };
}
