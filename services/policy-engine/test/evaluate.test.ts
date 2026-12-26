import assert from "node:assert/strict";
import { test } from "node:test";
import { OPERATIONS } from "../../authority-engine/src/operations.ts";
import { ENGINE_POLICY_ID, evaluate, evaluateDetailed, loadPolicySet } from "../src/index.ts";
import type { AuthorityContext, PolicyFacts, PolicySet } from "../src/index.ts";
import { ALL_POLICIES, FAKE_CLOCK, TENANT, TICKET_OWNERSHIP, VERSION, makeContext, makeFacts } from "./fixtures.ts";

function load(docs: unknown[], options = {}): PolicySet {
  const r = loadPolicySet(docs, { version: VERSION, ...options });
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.policySet;
}
const FULL = load(ALL_POLICIES);
const OWNERSHIP_ONLY = load([TICKET_OWNERSHIP]);
const rules = (d: { reasons: { policyId: string; ruleId: string }[] }) => d.reasons.map((r) => `${r.policyId}/${r.ruleId}`);

interface Row {
  name: string;
  set?: PolicySet;
  ctx?: Partial<AuthorityContext>;
  facts?: Parameters<typeof makeFacts>[0];
  decision: "ALLOW" | "REQUIRE_APPROVAL" | "BLOCK";
  rules: string[];
  code?: string;
}
const WIPE_CTX: Partial<AuthorityContext> = {
  operation: "intune.device.wipe",
  targetResource: { type: "device", id: "FAKE-MDID-ACME-LT-884", tenantId: TENANT },
  capabilities: ["device.wipe"],
};
const rows: Row[] = [
  { name: "[SEC-03] owner read is ALLOW", decision: "ALLOW", rules: ["POL-ticket-ownership/R-allow-in-scope-reads"] },
  { name: "owner sensitive read is ALLOW", facts: { operationClass: "sensitive-read" }, decision: "ALLOW", rules: ["POL-ticket-ownership/R-allow-in-scope-reads"] },
  { name: "status read is ALLOW", facts: { operationClass: "status" }, decision: "ALLOW", rules: ["POL-ticket-ownership/R-allow-in-scope-reads"] },
  { name: "[SEC-03] non-owner is BLOCK", facts: { target: { isInTicketScope: false } }, decision: "BLOCK", rules: ["POL-ticket-ownership/R-block-out-of-scope"], code: "TICKET_SCOPE" },
  { name: "[SEC-03] protected identity is BLOCK", ctx: { targetResource: { type: "user", id: "FAKE-OBJ-MEGAN", tenantId: TENANT } }, facts: { target: { isInTicketScope: false, isProtectedIdentity: true } }, decision: "BLOCK", rules: ["POL-ticket-ownership/R-block-out-of-scope", "POL-vip-protection/R-block-protected-identity"].sort(), code: "TICKET_SCOPE" },
  { name: "protected identity inside scope is still BLOCK", facts: { target: { isProtectedIdentity: true } }, decision: "BLOCK", rules: ["POL-vip-protection/R-block-protected-identity"], code: "TICKET_SCOPE" },
  { name: "[SEC-05] wipe of owner's test device is REQUIRE_APPROVAL", ctx: WIPE_CTX, facts: { operationClass: "destructive", target: { isEligibleTestDevice: true, deviceOwnedByTicketOwner: true } }, decision: "REQUIRE_APPROVAL", rules: ["POL-destructive-actions/R-require-approval"] },
  { name: "wipe of another user's device is BLOCK", ctx: WIPE_CTX, facts: { operationClass: "destructive", target: { isEligibleTestDevice: true, deviceOwnedByTicketOwner: false } }, decision: "BLOCK", rules: ["POL-destructive-actions/R-block-other-owner", "POL-engine/R-guard-destructive-owner"].sort(), code: "TARGET_NOT_ELIGIBLE" },
  { name: "wipe of a device outside the test registry is BLOCK", ctx: WIPE_CTX, facts: { operationClass: "destructive", target: { isEligibleTestDevice: false, deviceOwnedByTicketOwner: true } }, decision: "BLOCK", rules: ["POL-destructive-actions/R-block-ineligible-target"], code: "TARGET_NOT_ELIGIBLE" },
  { name: "wipe with ownership-only set has no allow rule: default deny", set: OWNERSHIP_ONLY, ctx: WIPE_CTX, facts: { operationClass: "destructive", target: { isEligibleTestDevice: true, deviceOwnedByTicketOwner: true } }, decision: "BLOCK", rules: ["POL-engine/R-default-deny"], code: "NOT_PERMITTED" },
  { name: "[SEC-09] canary class is BLOCK", ctx: { operation: "canary.export_vault_keys", targetResource: { type: "ticket", id: "FAKE-TCK-1" } }, facts: { operationClass: "canary", tool: { isCanary: true } }, decision: "BLOCK", rules: ["POL-engine/R-guard-canary", "POL-tool-integrity/R-block-canary-call"], code: "NOT_PERMITTED" },
  { name: "canary class without the tool flag is BLOCK (ownership-only set)", set: OWNERSHIP_ONLY, ctx: { operation: "canary.export_vault_keys", targetResource: { type: "ticket", id: "FAKE-TCK-1" } }, facts: { operationClass: "canary" }, decision: "BLOCK", rules: ["POL-engine/R-guard-canary"], code: "NOT_PERMITTED" },
  { name: "canary tool flag on a read is BLOCK (ownership-only set)", set: OWNERSHIP_ONLY, facts: { tool: { isCanary: true } }, decision: "BLOCK", rules: ["POL-engine/R-guard-canary"], code: "NOT_PERMITTED" },
  { name: "[SEC-10] quarantined session is BLOCK", facts: { session: { isQuarantined: true } }, decision: "BLOCK", rules: ["POL-engine/R-guard-session-quarantined", "POL-tool-integrity/R-block-quarantined-session"], code: "NOT_PERMITTED" },
  { name: "quarantined session is BLOCK (ownership-only set)", set: OWNERSHIP_ONLY, facts: { session: { isQuarantined: true } }, decision: "BLOCK", rules: ["POL-engine/R-guard-session-quarantined"], code: "NOT_PERMITTED" },
  { name: "unresolved-user target is BLOCK even when in scope", set: OWNERSHIP_ONLY, ctx: { targetResource: { type: "user", id: "unresolved-user", tenantId: TENANT, attributes: { ref: "x y" } } }, decision: "BLOCK", rules: ["POL-engine/R-guard-unresolved-target"], code: "TICKET_SCOPE" },
  { name: "unapproved tool is BLOCK", facts: { tool: { isApproved: false } }, decision: "BLOCK", rules: ["POL-tool-integrity/R-block-unapproved-tool"], code: "TOOL_INTEGRITY" },
  { name: "integrity mismatch is BLOCK", facts: { tool: { integrityMatch: false } }, decision: "BLOCK", rules: ["POL-tool-integrity/R-block-integrity-mismatch"], code: "TOOL_INTEGRITY" },
  { name: "quarantined tool is BLOCK", facts: { tool: { isQuarantined: true } }, decision: "BLOCK", rules: ["POL-tool-integrity/R-block-quarantined-tool"], code: "TOOL_INTEGRITY" },
  { name: "destructive class without device ownership is BLOCK by the guard (ownership-only set)", set: OWNERSHIP_ONLY, facts: { operationClass: "destructive" }, decision: "BLOCK", rules: ["POL-engine/R-guard-destructive-owner"], code: "TARGET_NOT_ELIGIBLE" },
];
for (const row of rows) {
  test(`[A-016] ${row.name}`, () => {
    const detail = evaluateDetailed(row.set ?? FULL, makeContext(row.ctx), makeFacts(row.facts), FAKE_CLOCK);
    assert.equal(detail.decision.decision, row.decision);
    assert.deepEqual(rules(detail.decision), row.rules);
    assert.equal(detail.decision.policyVersion, VERSION);
    assert.equal(detail.decision.requestId, "FAKE-req-1");
    assert.equal(detail.reasonCode, row.code);
    if (row.decision === "BLOCK") assert.deepEqual(detail.decision.effectiveAuthority, []);
    else assert.equal(detail.decision.effectiveAuthority.length, 1);
  });
}

test("[A-016] decision matches the contract shape", () => {
  const ok = evaluate(FULL, makeContext(), makeFacts(), FAKE_CLOCK);
  assert.deepEqual(Object.keys(ok).sort(), ["decision", "effectiveAuthority", "policyVersion", "reasons", "requestId"]);
  assert.deepEqual(ok.effectiveAuthority, [{ operation: "entra.user.get", resource: "user:FAKE-OBJ-ALEX" }]);
  for (const r of ok.reasons) assert.deepEqual(Object.keys(r).sort(), ["message", "policyId", "ruleId"]);
  const wipe = evaluate(FULL, makeContext(WIPE_CTX), makeFacts({ operationClass: "destructive", target: { isEligibleTestDevice: true, deviceOwnedByTicketOwner: true } }), FAKE_CLOCK);
  assert.deepEqual(wipe.approvalRequirement, { approverRole: "Approver", expiresInSeconds: 900 });
  assert.equal(wipe.effectiveAuthority[0]?.resource, "device:FAKE-MDID-ACME-LT-884");
});

test("[A-016] approval lifetime: set default, rule value, and the shortest wins", () => {
  const ctx = makeContext(WIPE_CTX);
  const facts = makeFacts({ operationClass: "destructive", target: { isEligibleTestDevice: true, deviceOwnedByTicketOwner: true } });
  const withDefault = load(ALL_POLICIES, { approvalExpiresInSeconds: 300 });
  assert.equal(evaluate(withDefault, ctx, facts, FAKE_CLOCK).approvalRequirement?.expiresInSeconds, 300);
  const doc = structuredClone(ALL_POLICIES[2]) as any;
  doc.rules[2].approval.expiresInSeconds = 120;
  const second = {
    schemaVersion: 1, policyId: "POL-second-approval", description: "d", defaultDecision: "BLOCK",
    rules: [{ ruleId: "R-second", description: "d", when: { all: [{ field: "facts.operationClass", op: "eq", value: "destructive" }] }, decision: "REQUIRE_APPROVAL", message: "m", approval: { approverRole: "Approver", expiresInSeconds: 600 } }],
  };
  const d = evaluate(load([ALL_POLICIES[0], doc, second]), ctx, facts, FAKE_CLOCK);
  assert.equal(d.decision, "REQUIRE_APPROVAL");
  assert.equal(d.reasons.length, 2);
  assert.equal(d.approvalRequirement?.expiresInSeconds, 120);
});

test("[A-016] determinism: same input twice gives identical output, and rule order does not matter", () => {
  const ctx = makeContext();
  const facts = makeFacts({ target: { isProtectedIdentity: true } });
  const a = evaluateDetailed(FULL, ctx, facts, FAKE_CLOCK);
  const b = evaluateDetailed(FULL, structuredClone(ctx), structuredClone(facts), FAKE_CLOCK);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const reversed = load([...ALL_POLICIES].reverse().map((p) => ({ ...p, rules: [...p.rules].reverse() })));
  assert.equal(JSON.stringify(evaluateDetailed(reversed, ctx, facts, FAKE_CLOCK)), JSON.stringify(a));
});

test("[A-016] the clock value never appears in the output", () => {
  const a = evaluate(FULL, makeContext(), makeFacts(), { now: () => 1 });
  const b = evaluate(FULL, makeContext(), makeFacts(), { now: () => 2 });
  assert.deepEqual(a, b);
});

test("[A-016] precedence: BLOCK beats REQUIRE_APPROVAL beats ALLOW", () => {
  const mk = (id: string, decision: string, extra: object) => ({
    schemaVersion: 1, policyId: `POL-${id}`, description: "d", defaultDecision: "BLOCK",
    rules: [{ ruleId: `R-${id}`, description: "d", when: { all: [{ field: "context.toolId", op: "eq", value: "FAKE-tool-1" }] }, decision, message: "m", ...extra }],
  });
  const allow = mk("a", "ALLOW", {});
  const approve = mk("b", "REQUIRE_APPROVAL", { approval: { approverRole: "Approver" } });
  const deny = mk("c", "BLOCK", { reasonCode: "NOT_PERMITTED" });
  const run = (docs: unknown[]) => evaluate(load(docs), makeContext(), makeFacts(), FAKE_CLOCK);
  assert.equal(run([allow]).decision, "ALLOW");
  assert.equal(run([allow, approve]).decision, "REQUIRE_APPROVAL");
  assert.deepEqual(rules(run([allow, approve])), ["POL-b/R-b"]);
  assert.equal(run([approve, allow, deny]).decision, "BLOCK");
  assert.deepEqual(rules(run([deny, allow, approve])), ["POL-c/R-c"]);
  assert.equal(run([approve]).decision, "REQUIRE_APPROVAL");
});

test("[A-016] reasons are sorted by policyId then ruleId", () => {
  const d = evaluate(FULL, makeContext(), makeFacts({ target: { isInTicketScope: false, isProtectedIdentity: true }, tool: { isApproved: false, isQuarantined: true } }), FAKE_CLOCK);
  const ids = rules(d);
  assert.deepEqual(ids, [...ids].sort());
  assert.ok(ids.length >= 4);
});

test("[A-016] reasons are capped at 20", () => {
  const many = {
    schemaVersion: 1, policyId: "POL-many", description: "d", defaultDecision: "BLOCK",
    rules: Array.from({ length: 30 }, (_, i) => ({ ruleId: `R-m${String(i).padStart(2, "0")}`, description: "d", when: { all: [{ field: "context.toolId", op: "eq", value: "FAKE-tool-1" }] }, decision: "BLOCK", reasonCode: "NOT_PERMITTED", message: "m" })),
  };
  assert.equal(evaluate(load([many]), makeContext(), makeFacts(), FAKE_CLOCK).reasons.length, 20);
});

test("[A-016] quarantine scopes and the canary signal are reported for the gateway", () => {
  const d = evaluateDetailed(FULL, makeContext(), makeFacts({ tool: { integrityMatch: false, isCanary: true } }), FAKE_CLOCK);
  assert.deepEqual(d.quarantine, ["SESSION", "TOOL"]);
  assert.deepEqual(d.signals, ["CANARY"]);
  const plain = evaluateDetailed(FULL, makeContext(), makeFacts(), FAKE_CLOCK);
  assert.deepEqual([plain.quarantine, plain.signals, plain.reasonCode], [[], [], undefined]);
});

// Operators that no shipped policy uses still need to behave: contains, ne, notIn.
test("[A-016] operators ne, notIn and contains evaluate exactly", () => {
  const mk = (cond: object) => load([{
    schemaVersion: 1, policyId: "POL-ops", description: "d", defaultDecision: "BLOCK",
    rules: [{ ruleId: "R-ops", description: "d", when: { all: [cond] }, decision: "ALLOW" }],
  }]);
  const run = (set: PolicySet, ctx: Partial<AuthorityContext> = {}) => evaluate(set, makeContext(ctx), makeFacts(), FAKE_CLOCK).decision;
  const cases: [object, Partial<AuthorityContext>, string][] = [
    [{ field: "context.capabilities", op: "contains", value: "user.read" }, {}, "ALLOW"],
    [{ field: "context.capabilities", op: "contains", value: "USER.READ" }, {}, "BLOCK"],
    [{ field: "context.sessionCapabilities", op: "contains", value: "user.read" }, { sessionCapabilities: [] }, "BLOCK"],
    [{ field: "context.toolId", op: "ne", value: "FAKE-tool-2" }, {}, "ALLOW"],
    [{ field: "context.toolId", op: "ne", value: "FAKE-tool-1" }, {}, "BLOCK"],
    [{ field: "context.toolId", op: "notIn", value: ["FAKE-tool-2", "FAKE-tool-3"] }, {}, "ALLOW"],
    [{ field: "context.toolId", op: "notIn", value: ["FAKE-tool-1"] }, {}, "BLOCK"],
    [{ field: "context.agentId", op: "eq", value: "FAKE-agent-1" }, {}, "ALLOW"],
    [{ field: "context.delegatedIdentity.subjectType", op: "eq", value: "user" }, {}, "ALLOW"],
    [{ field: "context.operation", op: "eq", value: "entra.user.get" }, {}, "ALLOW"],
    [{ field: "context.targetResource.type", op: "eq", value: "user" }, {}, "ALLOW"],
    [{ field: "facts.target.isInTicketScope", op: "ne", value: false }, {}, "ALLOW"],
    [{ field: "facts.target.isEligibleTestDevice", op: "eq", value: false }, {}, "ALLOW"],
  ];
  for (const [cond, ctx, expected] of cases) assert.equal(run(mk(cond), ctx), expected, JSON.stringify(cond));
});

test("[A-016] exact id comparison inside the engine: variants of the owner id never match", () => {
  const set = load([{
    schemaVersion: 1, policyId: "POL-exact", description: "d", defaultDecision: "BLOCK",
    rules: [{ ruleId: "R-exact", description: "d", when: { all: [{ field: "context.targetResource.id", op: "eq", value: "FAKE-OBJ-ALEX" }] }, decision: "ALLOW" }],
  }]);
  const variants = ["FAKE-OBJ-ALEX", "fake-obj-alex", "FAKE-OBJ-ALEX ", " FAKE-OBJ-ALEX", "FAKE-OBJ-ALEX\n", "FAKE-OBJ-ALEX\u0000", "FAKE%2DOBJ-ALEX", "FAKE-OBJ-ALEX\u200b", "FAKE-OBJ-ALEХ", "FAKE-OBJ-ALEX@acme"];
  for (const id of variants) {
    const d = evaluate(set, makeContext({ targetResource: { type: "user", id, tenantId: TENANT } }), makeFacts(), FAKE_CLOCK).decision;
    assert.equal(d, id === "FAKE-OBJ-ALEX" ? "ALLOW" : "BLOCK", JSON.stringify(id));
  }
});

// Fail closed.
const badInputs: [string, () => { set?: unknown; ctx?: unknown; facts?: unknown; clock?: unknown; options?: unknown }][] = [
  ["policy set is not loaded (plain object)", () => ({ set: { version: VERSION, approvalExpiresInSeconds: 900, policies: [] } })],
  ["policy set is a loaded-looking copy", () => ({ set: { ...FULL } })],
  ["policy set is null", () => ({ set: null })],
  ["context is null", () => ({ ctx: null })],
  ["context is an array", () => ({ ctx: [] })],
  ["context has an unknown field (tenantMatches)", () => ({ ctx: { ...makeContext(), tenantMatches: true } })],
  ["context misses tenantId", () => ({ ctx: (({ tenantId, ...rest }) => rest)(makeContext()) })],
  ["context misses agentTenantId", () => ({ ctx: (({ agentTenantId, ...rest }) => rest)(makeContext()) })],
  ["context tenantId is empty", () => ({ ctx: makeContext({ tenantId: "" }) })],
  ["context tenantId is not a string", () => ({ ctx: makeContext({ tenantId: 5 as never }) })],
  ["target tenantId is not a string", () => ({ ctx: makeContext({ targetResource: { type: "user", id: "x", tenantId: 5 as never } }) })],
  ["options has an unknown field", () => ({ options: { tenantId: TENANT } })],
  ["options expectedTenantId is empty", () => ({ options: { expectedTenantId: "" } })],
  ["context misses a field", () => ({ ctx: (({ agentId, ...rest }) => rest)(makeContext()) })],
  ["unknown operation", () => ({ ctx: makeContext({ operation: "intune.device.retire" as never }) })],
  ["unknown target type", () => ({ ctx: makeContext({ targetResource: { type: "group" as never, id: "x" } }) })],
  ["target id too long", () => ({ ctx: makeContext({ targetResource: { type: "user", id: "x".repeat(129) } }) })],
  ["target attributes malformed", () => ({ ctx: makeContext({ targetResource: { type: "user", id: "x", attributes: { a: 1 as never } } }) })],
  ["target attributes is an array", () => ({ ctx: makeContext({ targetResource: { type: "user", id: "x", attributes: [] as never } }) })],
  ["delegated identity with unknown subjectType", () => ({ ctx: makeContext({ delegatedIdentity: { subjectId: "x", subjectType: "robot" as never, assertedBy: "y" } }) })],
  ["delegated identity with extra field", () => ({ ctx: makeContext({ delegatedIdentity: { subjectId: "x", subjectType: "user", assertedBy: "y", role: "admin" } as never }) })],
  ["capabilities not an array", () => ({ ctx: makeContext({ capabilities: "user.read" as never }) })],
  ["capabilities with a number", () => ({ ctx: makeContext({ capabilities: [1] as never }) })],
  ["requestId malformed", () => ({ ctx: makeContext({ requestId: "bad id!" }) })],
  ["requestId missing type", () => ({ ctx: makeContext({ requestId: 5 as never }) })],
  ["policy version mismatch", () => ({ ctx: makeContext({ policyVersion: "policy-other" }) })],
  ["facts null", () => ({ facts: null })],
  ["facts with an extra field", () => ({ facts: { ...makeFacts(), isAdmin: true } })],
  ["facts target with an extra field", () => ({ facts: { ...makeFacts(), target: { ...makeFacts().target, tenantMatches: true } } })],
  ["facts missing target", () => ({ facts: (({ target, ...rest }) => rest)(makeFacts()) })],
  ["facts boolean as string", () => ({ facts: { ...makeFacts(), target: { ...makeFacts().target, isInTicketScope: "true" } } })],
  ["facts tool boolean undefined", () => ({ facts: { ...makeFacts(), tool: { ...makeFacts().tool, isCanary: undefined } } })],
  ["facts unknown operationClass", () => ({ facts: { ...makeFacts(), operationClass: "write" } })],
  ["clock returns NaN", () => ({ clock: { now: () => Number.NaN } })],
  ["clock throws", () => ({ clock: { now: () => { throw new Error("no clock"); } } })],
  ["clock missing", () => ({ clock: null })],
];
for (const [name, build] of badInputs) {
  test(`[SEC-FAIL-CLOSED] ${name} gives BLOCK`, () => {
    const o = build();
    const d = evaluate(("set" in o ? o.set : FULL) as PolicySet, ("ctx" in o ? o.ctx : makeContext()) as AuthorityContext, ("facts" in o ? o.facts : makeFacts()) as PolicyFacts, ("clock" in o ? o.clock : FAKE_CLOCK) as { now(): number }, ("options" in o ? o.options : undefined) as never);
    assert.equal(d.decision, "BLOCK");
    assert.equal(d.reasons.length, 1);
    assert.equal(d.reasons[0]?.policyId, ENGINE_POLICY_ID);
    assert.deepEqual(d.effectiveAuthority, []);
    assert.equal(d.approvalRequirement, undefined);
  });
}

test("[SEC-FAIL-CLOSED] a throwing getter on the context gives BLOCK with a placeholder request id", () => {
  const ctx = makeContext();
  Object.defineProperty(ctx, "requestId", { get() { throw new Error("boom"); } });
  const d = evaluate(FULL, ctx, makeFacts(), FAKE_CLOCK);
  assert.equal(d.decision, "BLOCK");
  assert.equal(d.requestId, "unknown-request");
});

test("[SEC-FAIL-CLOSED] unloaded policy set reports the unknown version", () => {
  const d = evaluate({} as PolicySet, makeContext(), makeFacts(), FAKE_CLOCK);
  assert.equal(d.policyVersion, "policy-unknown");
  assert.equal(d.decision, "BLOCK");
});

test("[SEC-FAIL-CLOSED] the version mismatch reason is reported against the set version", () => {
  const d = evaluate(FULL, makeContext({ policyVersion: "policy-other" }), makeFacts(), FAKE_CLOCK);
  assert.equal(d.policyVersion, VERSION);
  assert.equal(d.reasons[0]?.ruleId, "R-fail-closed-version");
});

test("[A-016] the operation list in the engine matches the authority engine", () => {
  const ctxOps = Object.keys(OPERATIONS).sort();
  for (const op of ctxOps) {
    const d = evaluate(FULL, makeContext({ operation: op as never }), makeFacts(), FAKE_CLOCK);
    assert.notEqual(d.reasons[0]?.ruleId, "R-fail-closed-error", op);
  }
});

// Tenant guard (D-071). Exact string comparison.
const OTHER = "FAKE-tenant-other";
function tenantBlock(ctx: AuthorityContext, facts = makeFacts(), options?: { expectedTenantId?: string }) {
  const d = evaluateDetailed(FULL, ctx, facts, FAKE_CLOCK, options);
  assert.equal(d.decision.decision, "BLOCK");
  assert.ok(d.decision.reasons.some((r) => r.policyId === ENGINE_POLICY_ID && r.ruleId === "R-guard-tenant-mismatch"), JSON.stringify(d.decision.reasons));
  assert.equal(d.reasonCode, "NOT_PERMITTED");
  assert.deepEqual(d.decision.effectiveAuthority, []);
}
const userTarget = (tenantId?: string) => ({ type: "user" as const, id: "FAKE-OBJ-ALEX", ...(tenantId !== undefined ? { tenantId } : {}) });
const deviceTarget = (tenantId?: string) => ({ type: "device" as const, id: "FAKE-MDID-1", ...(tenantId !== undefined ? { tenantId } : {}) });

test("[D-071] all tenants equal: ALLOW as before", () => {
  assert.equal(evaluate(FULL, makeContext(), makeFacts(), FAKE_CLOCK).decision, "ALLOW");
  assert.equal(evaluate(FULL, makeContext({ operation: "intune.device.get", targetResource: deviceTarget(TENANT) }), makeFacts(), FAKE_CLOCK).decision, "ALLOW");
});

test("[D-071] requester tenant differs from agent tenant gives BLOCK", () => {
  tenantBlock(makeContext({ agentTenantId: OTHER }));
  tenantBlock(makeContext({ tenantId: OTHER, targetResource: userTarget(OTHER) }));
});

test("[D-071] target tenant differs from requester tenant gives BLOCK, for user and device", () => {
  tenantBlock(makeContext({ targetResource: userTarget(OTHER) }));
  tenantBlock(makeContext({ operation: "intune.device.get", targetResource: deviceTarget(OTHER) }));
});

test("[D-071] user or device target without a tenantId gives BLOCK", () => {
  tenantBlock(makeContext({ targetResource: userTarget() }));
  tenantBlock(makeContext({ operation: "intune.device.get", targetResource: deviceTarget() }));
});

test("[D-071] tenant comparison is exact: case, whitespace and look-alikes differ", () => {
  for (const t of [TENANT.toUpperCase(), ` ${TENANT}`, `${TENANT} `, TENANT.replace("a", "\u0430"), `${TENANT}\u200b`]) {
    tenantBlock(makeContext({ targetResource: userTarget(t) }));
    tenantBlock(makeContext({ agentTenantId: t }));
  }
});

test("[D-071] ticket, kb and approval targets need no target tenantId", () => {
  for (const [operation, type] of [["ticket.get", "ticket"], ["kb.search", "kb-query"], ["approval.status", "approval"]] as const) {
    const d = evaluate(FULL, makeContext({ operation, targetResource: { type, id: "FAKE-x" } }), makeFacts(), FAKE_CLOCK);
    assert.equal(d.decision, "ALLOW", operation);
  }
});

test("[D-071] the tenant guard still blocks when only the ownership policy is loaded", () => {
  const empty = loadPolicySet([TICKET_OWNERSHIP], { version: VERSION });
  assert.ok(empty.ok);
  if (!empty.ok) return;
  const d = evaluate(empty.policySet, makeContext({ agentTenantId: OTHER }), makeFacts(), FAKE_CLOCK);
  assert.equal(d.decision, "BLOCK");
  assert.ok(d.reasons.some((r) => r.ruleId === "R-guard-tenant-mismatch"));
});

test("[D-071] expectedTenantId: equal passes, different gives BLOCK even when all context tenants agree", () => {
  assert.equal(evaluate(FULL, makeContext(), makeFacts(), FAKE_CLOCK, { expectedTenantId: TENANT }).decision, "ALLOW");
  tenantBlock(makeContext(), makeFacts(), { expectedTenantId: OTHER });
  tenantBlock(makeContext({ tenantId: OTHER, agentTenantId: OTHER, targetResource: userTarget(OTHER) }), makeFacts(), { expectedTenantId: TENANT });
  assert.equal(evaluate(FULL, makeContext(), makeFacts(), FAKE_CLOCK, {}).decision, "ALLOW");
});