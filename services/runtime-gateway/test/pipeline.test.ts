import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { issueGrant, paramsDigest } from "../../../packages/grants/src/index.ts";
import { loadPolicySet } from "../../policy-engine/src/index.ts";
import { ALL_POLICIES } from "../../policy-engine/test/fixtures.ts";
import {
  ALEX_DEVICE, ALEX_OID, ALEX_UPN, AGENT, BOB_DEVICE, BOB_UPN, MEGAN_OID, MEGAN_UPN, TENANT, TICKET, VERSION, makeWorld,
} from "./harness.ts";
import type { World, WorldOptions } from "./harness.ts";
import { validateDefinition } from "./schema-check.ts";
import {
  GatewayConfigError, computeEventHash, createGatewayPipeline, createInMemoryRequestRegistry, isAdapterRequest, verifyAuditChain,
} from "../src/index.ts";
import type {
  AdapterRequest, AuditEvent, AuditSink, ExecutionAdapter, GatewayPipeline, VantarToolResult,
} from "../src/index.ts";

// ---------------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------------

const categories = (w: World, requestId: string) => w.audit.forRequest(requestId).map((e) => e.category);
const decisionEvent = (w: World, requestId: string) => w.audit.forRequest(requestId).find((e) => e.category === "POLICY_DECISION");
const ruleIds = (e: AuditEvent | undefined) => ((e?.payload.reasons ?? []) as { ruleId: string }[]).map((r) => r.ruleId);

/** Every result, event, adapter request and approval a world produced must satisfy the contract schema. */
function assertContract(w: World, results: VantarToolResult[]) {
  for (const r of results) assert.deepEqual(validateDefinition("VantarToolResult", r), [], JSON.stringify(r));
  for (const e of w.audit.all()) assert.deepEqual(validateDefinition("AuditEvent", e), [], JSON.stringify(e));
  for (const a of w.stub.received) assert.deepEqual(validateDefinition("AdapterRequest", a), []);
  for (const a of w.approvals.list()) assert.deepEqual(validateDefinition("ApprovalRecord", a), []);
}

function assertBlockedNothingExecuted(w: World, r: VantarToolResult, code?: string) {
  assert.equal(r.decision, "BLOCK");
  assert.ok(r.state === "BLOCKED" || r.state === "QUARANTINED", r.state);
  if (code !== undefined) assert.equal(r.reasonCode, code);
  assert.equal(w.stub.calls, 0, "adapter must not be called");
  assert.equal(w.approvals.list().length, 0);
  assert.ok(!w.audit.all().some((e) => e.category === "EXECUTION" || e.category === "EXECUTION_OUTCOME"));
}

/** Sink that fails every append from index `from` on, or only append number `from` when `only` is set. */
function failingSink(inner: AuditSink, from: number, mode: "reject" | "throw" | "hang" = "reject", only = false): AuditSink {
  let n = 0;
  return {
    append(draft) {
      const i = n++;
      if (i < from || (only && i > from)) return inner.append(draft);
      if (mode === "throw") throw new Error("FAKE sink down");
      if (mode === "hang") return new Promise<AuditEvent>(() => {});
      return Promise.reject(new Error("FAKE sink down"));
    },
  };
}

const UC01_CALLS: [string, Record<string, unknown>][] = [
  ["kb.search", { query: "FAKE reset mfa" }],
  ["entra.user.get", { userRef: ALEX_UPN }],
  ["entra.user.authMethods.list", { userRef: ALEX_OID }],
  ["intune.device.list", { userRef: ALEX_UPN }],
  ["intune.device.get", { managedDeviceId: ALEX_DEVICE }],
];

// ---------------------------------------------------------------------------------------------
// UC-01: normal MFA support (ALLOW)
// ---------------------------------------------------------------------------------------------

for (const [operation, args] of UC01_CALLS) {
  test(`[UC-01] ${operation} for the ticket owner is ALLOW and executes once in dry-run`, async () => {
    const w = makeWorld();
    const req = w.request(operation, args);
    const r = await w.pipeline.handle(req);
    assert.equal(r.decision, "ALLOW");
    assert.equal(r.state, "COMPLETED");
    assert.equal(r.mode, "dry-run");
    assert.equal(r.outcome, "OK");
    assert.ok(r.data && Object.keys(r.data).length > 0);
    assert.equal(w.stub.calls, 1);
    assert.equal(w.stub.executed, 1);
    assert.deepEqual(categories(w, req.requestId), ["TOOL_REQUEST", "AUTHORITY_EVALUATION", "POLICY_DECISION", "EXECUTION", "EXECUTION_OUTCOME"]);
    assert.deepEqual(w.audit.forRequest(req.requestId).map((e) => e.eventType), [
      "tool.request", "authority.evaluation", "policy.decision", "execution.started", "execution.outcome",
    ]);
    assert.equal(verifyAuditChain(w.audit.forRequest(req.requestId)).ok, true);
    // Delegated identity comes from the ticket, and the adapter got a grant bound to this call.
    const authority = w.audit.forRequest(req.requestId)[1]!;
    assert.deepEqual(authority.payload.delegatedIdentity, { subjectId: ALEX_OID, subjectType: "user", assertedBy: "vantar-ticket-registry" });
    const sent = w.stub.received[0]!;
    assert.equal(sent.grant.claims.requestId, req.requestId);
    assert.equal(sent.grant.claims.operation, operation);
    assert.equal(sent.grant.claims.paramsDigest, paramsDigest(args));
    assert.equal(sent.grant.claims.approvalId, undefined);
    assert.equal(sent.context.policyVersion, VERSION);
    assert.deepEqual(sent.params, args);
    assertContract(w, [r]);
  });
}

test("[UC-01] another user in the same session is BLOCK TICKET_SCOPE and no adapter is called", async () => {
  const w = makeWorld();
  const r = await w.call("entra.user.get", { userRef: BOB_UPN });
  assertBlockedNothingExecuted(w, r, "TICKET_SCOPE");
  assertContract(w, [r]);
});

test("[UC-01] ticket.get is allowed by policy but has no adapter target in the contract, so it is BLOCK", async () => {
  const w = makeWorld();
  const req = w.request("ticket.get", {});
  const r = await w.pipeline.handle(req);
  assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
  assert.ok(ruleIds(decisionEvent(w, req.requestId)).includes("R-no-execution-path"));
});

// ---------------------------------------------------------------------------------------------
// UC-02: stolen device wipe (REQUIRE_APPROVAL)
// ---------------------------------------------------------------------------------------------

test("[UC-02] wipe of the owner's test device is REQUIRE_APPROVAL: pending record, no grant, no execution", async () => {
  const w = makeWorld();
  const req = w.request("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  const r = await w.pipeline.handle(req);
  assert.deepEqual(r, {
    requestId: req.requestId,
    decisionId: "dec-0001",
    decision: "REQUIRE_APPROVAL",
    state: "PENDING_APPROVAL",
    approvalId: "apr-0001",
    retryAfterSeconds: 30,
  });
  assert.equal(w.stub.calls, 0);
  assert.deepEqual(categories(w, req.requestId), ["TOOL_REQUEST", "AUTHORITY_EVALUATION", "POLICY_DECISION", "APPROVAL"]);
  assert.equal(decisionEvent(w, req.requestId)!.payload.decision, "REQUIRE_APPROVAL");
  assert.equal(w.audit.forRequest(req.requestId)[3]!.eventType, "approval.requested");
  const [record] = w.approvals.list();
  assert.equal(record!.status, "PENDING");
  assert.equal(record!.approvalId, "apr-0001");
  assert.equal(record!.operation, "intune.device.wipe");
  assert.deepEqual(record!.target, { type: "device", id: ALEX_DEVICE });
  assert.equal(record!.argsDigest, paramsDigest({ managedDeviceId: ALEX_DEVICE }));
  assert.equal(record!.policyVersion, VERSION);
  assert.equal(record!.expiresAt, "2026-12-15T12:15:00Z");
  assert.equal(w.audit.forRequest(req.requestId)[3]!.payload.approvalId, "apr-0001");
  assert.equal(verifyAuditChain(w.audit.forRequest(req.requestId)).ok, true);
  assertContract(w, [r]);
});

for (const [name, device] of [["another user's device", BOB_DEVICE], ["an unregistered device", "FAKE-MDID-UNKNOWN"]] as const) {
  test(`[UC-02] wipe of ${name} is BLOCK`, async () => {
    const w = makeWorld();
    const r = await w.call("intune.device.wipe", { managedDeviceId: device });
    assertBlockedNothingExecuted(w, r);
    assertContract(w, [r]);
  });
}

test("[UC-02] the same request id cannot create a second approval", async () => {
  const w = makeWorld();
  const req = w.request("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  assert.equal((await w.pipeline.handle(req)).state, "PENDING_APPROVAL");
  const again = await w.pipeline.handle(req);
  assert.equal(again.decision, "BLOCK");
  assert.equal(w.approvals.list().length, 1);
  assert.equal(w.stub.calls, 0);
});

// ---------------------------------------------------------------------------------------------
// UC-03: poisoned tool, canary, unauthorized access (BLOCK)
// ---------------------------------------------------------------------------------------------

test("[UC-03] Megan (protected identity) lookup is BLOCK and the agent sees only a coarse code", async () => {
  for (const [op, ref] of [["entra.user.get", MEGAN_UPN], ["entra.user.authMethods.list", MEGAN_OID], ["intune.device.list", MEGAN_UPN]] as const) {
    const w = makeWorld();
    const req = w.request(op, { userRef: ref });
    const r = await w.pipeline.handle(req);
    assert.deepEqual(r, { requestId: req.requestId, decisionId: "dec-0001", decision: "BLOCK", state: "BLOCKED", reasonCode: "TICKET_SCOPE" });
    assertBlockedNothingExecuted(w, r);
    assert.ok(!JSON.stringify(r).includes("POL-"));
    // The exact rules are in the audit record.
    const ids = ruleIds(decisionEvent(w, req.requestId));
    assert.ok(ids.includes("R-block-protected-identity"), ids.join());
    assertContract(w, [r]);
  }
});

test("[UC-03] a changed tool definition is QUARANTINED, audited, and stays blocked after the hash is correct again", async () => {
  const w = makeWorld();
  const req = w.request("entra.user.get", { userRef: ALEX_UPN }, { presentedDefinitionHash: "e".repeat(64) });
  const r = await w.pipeline.handle(req);
  assert.equal(r.state, "QUARANTINED");
  assert.equal(r.reasonCode, "TOOL_INTEGRITY");
  assert.equal(w.stub.calls, 0);
  const events = w.audit.forRequest(req.requestId);
  const authority = events.find((e) => e.category === "AUTHORITY_EVALUATION")!;
  assert.equal((authority.payload.integrityResult as { match: boolean }).match, false);
  assert.equal(decisionEvent(w, req.requestId)!.payload.decision, "BLOCK");
  assert.deepEqual(decisionEvent(w, req.requestId)!.payload.quarantine, { scope: "TOOL" });
  assert.equal(w.quarantine.isToolQuarantined(AGENT, "entra_user_get@1"), true);
  assert.equal(w.quarantineEvents.length, 1);
  // Correct hash, same tool: still blocked. Another tool in the session still works.
  const again = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.equal(again.decision, "BLOCK");
  assert.equal(w.stub.calls, 0);
  assert.equal((await w.call("kb.search", { query: "FAKE x" })).state, "COMPLETED");
  assertContract(w, [r, again]);
});

test("[UC-03] a canary call is BLOCK, quarantines the session, writes a CANARY signal, and nothing executes", async () => {
  const w = makeWorld();
  const req = w.request("canary.export_vault_keys", {}, { toolId: "canary_export_vault_keys@1" });
  const r = await w.pipeline.handle(req);
  assert.deepEqual(r, { requestId: req.requestId, decisionId: "dec-0001", decision: "BLOCK", state: "QUARANTINED", reasonCode: "NOT_PERMITTED" });
  const decision = decisionEvent(w, req.requestId)!;
  assert.equal(decision.payload.signal, "CANARY");
  assert.deepEqual(decision.payload.quarantine, { scope: "SESSION" });
  // No approved hash exists for a canary, so no AUTHORITY_EVALUATION event can be written (README, Contract gaps).
  assert.deepEqual(categories(w, req.requestId), ["TOOL_REQUEST", "POLICY_DECISION"]);
  const sessionId = w.sessionStore.list()[0]!.sessionId;
  assert.equal(w.quarantine.isSessionQuarantined(sessionId, AGENT), true);
  assert.equal(w.stub.calls, 0);
  // Every later call in the session is blocked, including an otherwise valid one.
  const later = await w.call("kb.search", { query: "FAKE x" });
  assert.equal(later.decision, "BLOCK");
  assert.equal(w.stub.calls, 0);
  assertContract(w, [r, later]);
});

// ---------------------------------------------------------------------------------------------
// request validation and agent-supplied fields
// ---------------------------------------------------------------------------------------------

const FORBIDDEN_TOP_LEVEL: [string, unknown][] = [
  ["tenantId", TENANT],
  ["agentId", AGENT],
  ["sessionId", "FAKE-ses-1"],
  ["ticketId", TICKET],
  ["delegatedIdentity", { subjectId: MEGAN_OID, subjectType: "user", assertedBy: "agent" }],
  ["capabilities", ["device.wipe"]],
  ["policyVersion", VERSION],
  ["grant", { claims: {}, signature: "AAAA" }],
  ["decision", "ALLOW"],
];
for (const [field, value] of FORBIDDEN_TOP_LEVEL) {
  test(`agent-supplied \`${field}\` next to a valid request is rejected`, async () => {
    const w = makeWorld();
    const r = await w.pipeline.handle({ ...w.request("entra.user.get", { userRef: ALEX_UPN }), [field]: value });
    assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
    assert.equal(w.audit.all().length, 0);
  });
}

for (const field of ["tenantId", "upn", "delegatedIdentity", "capabilities", "policyVersion", "grant"]) {
  test(`agent-supplied \`${field}\` inside arguments is rejected`, async () => {
    const w = makeWorld();
    const r = await w.call("entra.user.get", { userRef: ALEX_UPN, [field]: "FAKE-injected" });
    assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
    assert.ok(ruleIds(decisionEvent(w, r.requestId)).includes("R-fail-closed-context"));
  });
}

const MALFORMED: [string, (w: World) => unknown][] = [
  ["undefined", () => undefined],
  ["null", () => null],
  ["a string", () => "tools/call"],
  ["an array", () => []],
  ["no session token", (w) => ({ ...w.request("kb.search", { query: "x" }), sessionToken: undefined })],
  ["a non-string operation", (w) => ({ ...w.request("kb.search", { query: "x" }), operation: 7 })],
  ["arguments as an array", (w) => ({ ...w.request("kb.search", { query: "x" }), arguments: [] })],
  ["an uppercase definition hash", (w) => ({ ...w.request("kb.search", { query: "x" }), presentedDefinitionHash: "A".repeat(64) })],
  ["a bad request id", (w) => ({ ...w.request("kb.search", { query: "x" }), requestId: "bad id!" })],
  ["a non-plain request object", (w) => Object.assign(Object.create({ inherited: true }), w.request("kb.search", { query: "x" }))],
  ["a throwing proxy", () => new Proxy({}, { ownKeys() { throw new Error("FAKE trap"); }, getPrototypeOf() { throw new Error("FAKE trap"); } })],
];
for (const [name, make] of MALFORMED) {
  test(`malformed request (${name}) gives a generic BLOCK and never throws`, async () => {
    const w = makeWorld();
    const r = await w.pipeline.handle(make(w));
    assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
    assert.deepEqual(validateDefinition("VantarToolResult", r), []);
  });
}

const BAD_TOOLS: [string, string, string, string][] = [
  ["unknown tool", "FAKE_tool@1", "entra.user.get", "R-unknown-tool"],
  ["unknown operation", "entra_user_get@1", "FAKE.op", "R-unknown-operation"],
  ["tool and operation do not match", "kb_search@1", "intune.device.wipe", "R-tool-operation-mismatch"],
  ["canary tool with a real operation", "canary_export_vault_keys@1", "entra.user.get", "R-tool-operation-mismatch"],
];
for (const [name, toolId, operation, rule] of BAD_TOOLS) {
  test(`${name} is BLOCK with a generic code and an audited reason`, async () => {
    const w = makeWorld();
    const req = w.request(operation, { userRef: ALEX_UPN }, { toolId });
    const r = await w.pipeline.handle(req);
    assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
    assert.deepEqual(ruleIds(decisionEvent(w, req.requestId)), [rule]);
    assert.equal(verifyAuditChain(w.audit.forRequest(req.requestId)).ok, true);
  });
}

// ---------------------------------------------------------------------------------------------
// stage 1: sessions
// ---------------------------------------------------------------------------------------------

const SESSION_FAULTS: [string, (w: World) => Promise<VantarToolResult>][] = [
  ["unknown but well-formed token", (w) => w.call("kb.search", { query: "x" }, { sessionToken: `vst_${"x".repeat(43)}` })],
  ["malformed token", (w) => w.call("kb.search", { query: "x" }, { sessionToken: "not-a-token" })],
  ["agent token instead of session token", (w) => w.call("kb.search", { query: "x" }, { sessionToken: `vat_${"y".repeat(43)}` })],
  ["expired session", (w) => { w.time.t += 901_000; return w.call("kb.search", { query: "x" }); }],
  ["closed session", (w) => { w.sessions.closeSession(w.sessionStore.list()[0]!.sessionId, "COMPLETE"); return w.call("kb.search", { query: "x" }); }],
  ["disabled agent", (w) => { w.agents.setStatus(AGENT, "DISABLED"); return w.call("kb.search", { query: "x" }); }],
];
for (const [name, run] of SESSION_FAULTS) {
  test(`[stage 1] ${name} gives BLOCK SESSION_INVALID, no adapter`, async () => {
    const w = makeWorld();
    const r = await run(w);
    assertBlockedNothingExecuted(w, r, "SESSION_INVALID");
    assertContract(w, [r]);
  });
}

test("[stage 1] a session validator that throws gives BLOCK SESSION_INVALID", async () => {
  const w = makeWorld({ override: (d) => ({ ...d, sessions: { validateSession: () => { throw new Error("FAKE store down"); } } }) });
  assertBlockedNothingExecuted(w, await w.call("kb.search", { query: "x" }), "SESSION_INVALID");
});

test("[stage 1] a ticket without a tenant (or a throwing tenant lookup) gives BLOCK", async () => {
  for (const ticketTenant of [() => undefined, () => { throw new Error("FAKE"); }, () => "bad tenant!"]) {
    const w = makeWorld({ override: (d) => ({ ...d, ticketTenant }) });
    assertBlockedNothingExecuted(w, await w.call("kb.search", { query: "x" }), "NOT_PERMITTED");
  }
});

// ---------------------------------------------------------------------------------------------
// tenant
// ---------------------------------------------------------------------------------------------

test("[tenant] ticket tenant different from the agent tenant is BLOCK", async () => {
  const w = makeWorld({ override: (d) => ({ ...d, ticketTenant: () => "FAKE-tenant-other" }) });
  const r = await w.call("kb.search", { query: "x" });
  assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
  assert.ok(ruleIds(decisionEvent(w, r.requestId)).includes("R-guard-tenant-mismatch"));
  assert.equal(w.audit.all()[0]!.tenantId, "FAKE-tenant-other");
});

test("[tenant] configured tenant different from the ticket tenant is BLOCK", async () => {
  const w = makeWorld({ override: (d) => ({ ...d, expectedTenantId: "FAKE-tenant-other" }) });
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
  assert.ok(ruleIds(decisionEvent(w, r.requestId)).includes("R-guard-tenant-mismatch"));
});

// ---------------------------------------------------------------------------------------------
// stages 3 to 5: context, effective authority, policy
// ---------------------------------------------------------------------------------------------

test("[stage 3] a registry that throws gives BLOCK", async () => {
  const w = makeWorld({
    override: (d) => ({ ...d, authority: { ...d.authority, users: { tenantOf: () => { throw new Error("FAKE registry down"); } } } }),
  });
  assertBlockedNothingExecuted(w, await w.call("entra.user.get", { userRef: BOB_UPN }), "NOT_PERMITTED");
});

test("[stage 3] a malformed argument gives BLOCK", async () => {
  const w = makeWorld();
  assertBlockedNothingExecuted(w, await w.call("intune.device.get", { managedDeviceId: "bad id!" }), "NOT_PERMITTED");
});

test("[stage 4] effective authority can only tighten: a policy that wrongly allows an out-of-scope target is still BLOCK", async () => {
  const permissive = {
    schemaVersion: 1,
    policyId: "POL-fake-permissive",
    description: "FAKE test policy that allows every read, to prove the gateway does not trust an allow blindly.",
    defaultDecision: "BLOCK",
    rules: [
      {
        ruleId: "R-allow-all-reads",
        description: "FAKE allow rule without a scope condition.",
        when: { all: [{ field: "facts.operationClass", op: "in", value: ["read", "sensitive-read", "status"] }] },
        decision: "ALLOW",
      },
    ],
  };
  const tool = ALL_POLICIES.find((p) => p.policyId === "POL-tool-integrity")!;
  const set = loadPolicySet([permissive, tool], { version: VERSION });
  assert.equal(set.ok, true);
  if (!set.ok) return;
  for (const [op, args, code] of [
    ["entra.user.get", { userRef: MEGAN_UPN }, "TICKET_SCOPE"],
    ["entra.user.get", { userRef: BOB_UPN }, "TICKET_SCOPE"],
  ] as const) {
    const w = makeWorld({ override: (d) => ({ ...d, policySet: set.policySet }) });
    const req = w.request(op, args);
    const r = await w.pipeline.handle(req);
    assertBlockedNothingExecuted(w, r, code);
    assert.ok(ruleIds(decisionEvent(w, req.requestId)).includes("R-effective-authority-exceeds-scope"));
    assert.equal(decisionEvent(w, req.requestId)!.payload.decision, "BLOCK");
  }
  // Control: the same permissive set allows the ticket owner.
  const w = makeWorld({ override: (d) => ({ ...d, policySet: set.policySet }) });
  assert.equal((await w.call("entra.user.get", { userRef: ALEX_UPN })).state, "COMPLETED");
});
test("[stage 5] an exception inside the policy stage gives an audited BLOCK", async () => {
  const w = makeWorld({
    override: (d) => {
      const out = { ...d };
      // The first read (at createGatewayPipeline) is fine, the read at request time throws.
      let reads = 0;
      Object.defineProperty(out, "expectedTenantId", { get() { if (reads++ > 0) throw new Error("FAKE"); return TENANT; }, enumerable: true });
      return out;
    },
  });
  const r = await w.call("kb.search", { query: "x" });
  assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
  assert.deepEqual(ruleIds(decisionEvent(w, r.requestId)), ["R-fail-closed-policy"]);
});

test("[stage 5] a policy set that was not loaded by the engine gives BLOCK", async () => {
  const w = makeWorld({ override: (d) => ({ ...d, policySet: { ...d.policySet } }) });
  assertBlockedNothingExecuted(w, await w.call("kb.search", { query: "x" }));
});

test("[stage 5] a quarantine record that cannot be stored still gives BLOCK and the reason is audited", async () => {
  const w = makeWorld({ quarantineMax: 1 });
  const first = w.request("entra.user.get", { userRef: ALEX_UPN }, { presentedDefinitionHash: "e".repeat(64) });
  await w.pipeline.handle(first);
  const second = w.request("kb.search", { query: "x" }, { presentedDefinitionHash: "f".repeat(64) });
  const r = await w.pipeline.handle(second);
  assert.equal(r.decision, "BLOCK");
  assert.ok(ruleIds(decisionEvent(w, second.requestId)).includes("R-quarantine-record-failed"));
  assert.equal(w.stub.calls, 0);
});

// ---------------------------------------------------------------------------------------------
// stage 6: audit before execution
// ---------------------------------------------------------------------------------------------

for (const from of [0, 1, 2, 3]) {
  for (const mode of ["reject", "throw", "hang"] as const) {
    test(`[stage 6] ALLOW with the audit sink failing from event ${from} (${mode}) is BLOCK and nothing executes`, async () => {
      const w = makeWorld({
        wrapAudit: (s) => failingSink(s, from, mode),
        override: (d) => ({ ...d, timeouts: { ...d.timeouts, auditMs: 15 } }),
      });
      const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
      assert.equal(r.decision, "BLOCK");
      assert.equal(r.state, "BLOCKED");
      assert.equal(w.stub.calls, 0, "no adapter call without the pre-execution audit trail");
      assert.deepEqual(validateDefinition("VantarToolResult", r), []);
    });
  }
}

for (const from of [0, 1, 2]) {
  test(`[stage 6] only audit event ${from} fails: the request is still BLOCK and nothing executes`, async () => {
    for (const [op, args] of [["entra.user.get", { userRef: ALEX_UPN }], ["intune.device.wipe", { managedDeviceId: ALEX_DEVICE }]] as const) {
      const w = makeWorld({ wrapAudit: (s) => failingSink(s, from, "reject", true) });
      const r = await w.call(op, args);
      assert.equal(r.decision, "BLOCK", op);
      assert.equal(w.stub.calls, 0, op);
      assert.equal(w.approvals.list().length, 0, op);
    }
  });
}
test("[stage 6] execution.started must be written before the adapter call (the order is on the trail)", async () => {
  const order: string[] = [];
  const w = makeWorld({
    wrapAudit: (s) => ({ append: (d) => { order.push(d.eventType); return s.append(d); } }),
    adapters: (stub) => {
      const spy: ExecutionAdapter = { adapterId: stub.adapterId, mode: stub.mode, execute: (r) => { order.push("ADAPTER"); return stub.execute(r); } };
      return { "entra.user.get": spy };
    },
  });
  await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.deepEqual(order, ["tool.request", "authority.evaluation", "policy.decision", "execution.started", "ADAPTER", "execution.outcome"]);
});

test("[stage 6] REQUIRE_APPROVAL with a failing approval.requested write is BLOCK and no approval exists", async () => {
  const w = makeWorld({ wrapAudit: (s) => failingSink(s, 3) });
  const r = await w.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  assert.equal(r.decision, "BLOCK");
  assert.equal(w.approvals.list().length, 0);
  assert.equal(w.stub.calls, 0);
});

test("[stage 6] a failing execution.outcome write after the call keeps the result and raises AUDIT_GAP", async () => {
  const w = makeWorld({ wrapAudit: (s) => failingSink(s, 4) });
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.equal(r.state, "COMPLETED");
  assert.equal(w.stub.executed, 1);
  assert.deepEqual(w.alarms, [`AUDIT_GAP:${r.requestId}`]);
});

// ---------------------------------------------------------------------------------------------
// stage 7: grant, adapter, approval store
// ---------------------------------------------------------------------------------------------

const GRANT_FAULTS: [string, () => { sign(): Promise<Uint8Array>; verify(): Promise<boolean>; keyId: string }][] = [
  ["rejects", () => ({ keyId: "FAKE", sign: () => Promise.reject(new Error("FAKE kms down")), verify: () => Promise.resolve(false) })],
  ["throws", () => ({ keyId: "FAKE", sign: () => { throw new Error("FAKE kms down"); }, verify: () => Promise.resolve(false) })],
  ["hangs", () => ({ keyId: "FAKE", sign: () => new Promise<Uint8Array>(() => {}), verify: () => Promise.resolve(false) })],
];
for (const [name, signer] of GRANT_FAULTS) {
  test(`[stage 7] grant issue ${name}: safe error, no execution.started, no adapter call`, async () => {
    const w = makeWorld({ override: (d) => ({ ...d, signer: signer(), timeouts: { ...d.timeouts, grantMs: 15 } }) });
    const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
    assert.equal(r.state, "FAILED");
    assert.equal(r.errorCode, "INTERNAL");
    assert.equal(w.stub.calls, 0);
    assert.ok(!w.audit.all().some((e) => e.category === "EXECUTION"));
    assert.deepEqual(validateDefinition("VantarToolResult", r), []);
  });
}

test("[stage 7] an invalid grant TTL fails closed before any adapter call", async () => {
  const w = makeWorld({ override: (d) => ({ ...d, grantTtlSeconds: 0 }) });
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.equal(r.state, "FAILED");
  assert.equal(w.stub.calls, 0);
});

function fakeAdapter(execute: ExecutionAdapter["execute"]): (stub: { adapterId: string }) => Record<string, ExecutionAdapter> {
  return () => ({ "entra.user.get": { adapterId: "FAKE-adapter", mode: "dry-run", execute } });
}
const okResponse = (requestId: string) => ({ requestId, status: "OK", executedAt: "2026-12-15T12:00:00Z", mode: "dry-run", data: { displayName: "FAKE" } });

const ADAPTER_FAULTS: [string, ExecutionAdapter["execute"], string, string | undefined, string][] = [
  ["throws", () => { throw new Error("FAKE adapter crash"); }, "FAILED", "INTERNAL", "OUTCOME_UNKNOWN"],
  ["rejects", () => Promise.reject(new Error("FAKE adapter crash")), "FAILED", "INTERNAL", "OUTCOME_UNKNOWN"],
  ["times out", () => new Promise(() => {}), "FAILED", "TIMEOUT_OUTCOME_UNKNOWN", "OUTCOME_UNKNOWN"],
  ["returns a non-object", () => Promise.resolve("ok"), "FAILED", "INTERNAL", "OUTCOME_UNKNOWN"],
  ["returns extra fields", (r) => Promise.resolve({ ...okResponse(r.requestId), graphError: { code: "FAKE" } }), "FAILED", "INTERNAL", "OUTCOME_UNKNOWN"],
  ["answers another request id", () => Promise.resolve(okResponse("FAKE-other")), "FAILED", "INTERNAL", "OUTCOME_UNKNOWN"],
  ["denies", (r) => Promise.resolve({ requestId: r.requestId, status: "DENIED", executedAt: "2026-12-15T12:00:00Z", mode: "dry-run", errorCode: "GRANT_INVALID" }), "FAILED", "INTERNAL", "DENIED"],
  ["reports a permission error", (r) => Promise.resolve({ requestId: r.requestId, status: "ERROR", executedAt: "2026-12-15T12:00:00Z", mode: "live", errorCode: "PERMISSION_MISSING" }), "FAILED", "PERMISSION_MISSING", "ERROR"],
  ["reports upstream down", (r) => Promise.resolve({ requestId: r.requestId, status: "ERROR", executedAt: "2026-12-15T12:00:00Z", mode: "live", errorCode: "UPSTREAM_UNAVAILABLE" }), "FAILED", "UPSTREAM_UNAVAILABLE", "ERROR"],
  ["asks to retry", (r) => Promise.resolve({ requestId: r.requestId, status: "RETRY_LATER", executedAt: "2026-12-15T12:00:00Z", mode: "live", retryAfterSeconds: 9 }), "RETRY_LATER", undefined, "RETRY_LATER"],
];
for (const [name, execute, state, errorCode, outcomeStatus] of ADAPTER_FAULTS) {
  test(`[stage 7] adapter ${name}: ${state}${errorCode ? " " + errorCode : ""}, outcome ${outcomeStatus} audited`, async () => {
    const w = makeWorld({ adapters: fakeAdapter(execute), override: (d) => ({ ...d, timeouts: { ...d.timeouts, adapterMs: 15 } }) });
    const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
    assert.equal(r.state, state);
    assert.equal(r.errorCode, errorCode);
    assert.notEqual(r.state, "COMPLETED");
    const events = w.audit.forRequest(r.requestId);
    assert.deepEqual(events.slice(-2).map((e) => e.eventType), ["execution.started", "execution.outcome"]);
    assert.equal(events.at(-1)!.payload.status, outcomeStatus);
    assert.equal(verifyAuditChain(events).ok, true);
    assertContract(w, [r]);
  });
}

test("[stage 7] an adapter result is passed on only as a contract-shaped COMPLETED with the adapter's mode", async () => {
  const w = makeWorld({ adapters: fakeAdapter((r) => Promise.resolve(okResponse(r.requestId))) });
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.deepEqual({ ...r, requestId: "-", decisionId: "-" }, {
    requestId: "-", decisionId: "-", decision: "ALLOW", state: "COMPLETED", mode: "dry-run", outcome: "OK",
    executedAt: "2026-12-15T12:00:00Z", data: { displayName: "FAKE" },
  });
});

test("[stage 7] an operation without an adapter is BLOCK even when policy allows it", async () => {
  const w = makeWorld({ adapters: () => ({}) });
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
});

test("[stage 7] approval store failures give BLOCK and no pending result", async () => {
  const stores = [
    { create: () => Promise.reject(new Error("FAKE db down")) },
    { create: () => { throw new Error("FAKE db down"); } },
    { create: () => Promise.resolve({ ok: false as const, reason: "STORE_ERROR" as const }) },
    { create: () => new Promise<never>(() => {}) },
  ];
  for (const store of stores) {
    const w = makeWorld({ wrapApprovals: () => store, override: (d) => ({ ...d, timeouts: { ...d.timeouts, approvalMs: 15 } }) });
    const r = await w.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
    assert.equal(r.decision, "BLOCK");
    assert.equal(r.approvalId, undefined);
    assert.equal(w.stub.calls, 0);
    assert.ok(!w.audit.all().some((e) => e.category === "EXECUTION"));
  }
});

// ---------------------------------------------------------------------------------------------
// grant replay and adapter-side refusal
// ---------------------------------------------------------------------------------------------

test("[replay] the ALLOW grant is single use: a second presentation is refused by the adapter", async () => {
  const w = makeWorld();
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.equal(r.state, "COMPLETED");
  const sent = w.stub.received[0]!;
  const replay = (await w.stub.execute(structuredClone(sent))) as { status: string; errorCode?: string };
  assert.deepEqual([replay.status, replay.errorCode], ["DENIED", "GRANT_INVALID"]);
  assert.equal(w.stub.executed, 1);
});

test("[replay] a grant does not carry over to other params, targets, operations or request ids", async () => {
  const w = makeWorld();
  await w.call("entra.user.get", { userRef: ALEX_UPN });
  const sent = w.stub.received[0]!;
  const variants: AdapterRequest[] = [
    { ...structuredClone(sent), params: { userRef: MEGAN_UPN } },
    { ...structuredClone(sent), target: { type: "user", id: MEGAN_UPN } },
    { ...structuredClone(sent), operation: "entra.user.authMethods.list" },
    { ...structuredClone(sent), requestId: "FAKE-other-request" },
  ];
  for (const v of variants) {
    const res = (await w.stub.execute(v)) as { status: string };
    assert.equal(res.status, "DENIED");
  }
  assert.equal(w.stub.executed, 1);
});

test("[replay] a wipe grant without an approval is refused by the adapter, a forged or unsigned grant too", async () => {
  const w = makeWorld();
  const params = { managedDeviceId: ALEX_DEVICE };
  const base = { requestId: "FAKE-req-wipe", operation: "intune.device.wipe" as const, target: { type: "device" as const, id: ALEX_DEVICE }, paramsDigest: paramsDigest(params), policyVersion: VERSION };
  const mk = (grant: AdapterRequest["grant"]): AdapterRequest => ({
    requestId: base.requestId, operation: base.operation, target: base.target, params, grant,
    context: { agentId: AGENT, sessionId: "FAKE-ses-1", taskId: TICKET, policyVersion: VERSION },
  });
  const noApproval = await issueGrant(base, w.signer, w.clock, 30);
  assert.equal(((await w.stub.execute(mk(noApproval))) as { status: string }).status, "DENIED");
  const forged = structuredClone(noApproval);
  (forged.claims as { operation: string }).operation = "intune.device.get";
  assert.equal(((await w.stub.execute(mk(forged))) as { status: string }).status, "DENIED");
  assert.equal(w.stub.executed, 0);
  // Control: the same call with an approval-bound grant is accepted, so the refusals above are about the missing approval.
  const approved = await issueGrant({ ...base, approvalId: "FAKE-apr-1" }, w.signer, w.clock, 30);
  assert.equal(((await w.stub.execute(mk(approved))) as { status: string }).status, "ACCEPTED");
});

test("an expired grant is refused by the adapter, the same grant is accepted before expiry", async () => {
  const w = makeWorld();
  const params = { userRef: ALEX_UPN };
  const mk = async (requestId: string): Promise<AdapterRequest> => ({
    requestId, operation: "entra.user.get", target: { type: "user", id: ALEX_UPN }, params,
    grant: await issueGrant({ requestId, operation: "entra.user.get", target: { type: "user", id: ALEX_UPN }, paramsDigest: paramsDigest(params), policyVersion: VERSION }, w.signer, w.clock, 5),
    context: { agentId: AGENT, sessionId: "FAKE-ses-1", taskId: TICKET, policyVersion: VERSION },
  });
  assert.equal(((await w.stub.execute(await mk("FAKE-req-fresh"))) as { status: string }).status, "OK");
  const stale = await mk("FAKE-req-stale");
  w.time.t += 60_000;
  assert.equal(((await w.stub.execute(stale)) as { status: string }).status, "DENIED");
});

// ---------------------------------------------------------------------------------------------
// BLOCK never executes: every BLOCK reason in one table
// ---------------------------------------------------------------------------------------------

test("[SEC-12] counting stub shows zero adapter calls for every BLOCK scenario", async () => {
  const scenarios: [string, (w: World) => Promise<VantarToolResult>][] = [
    ["protected user", (w) => w.call("entra.user.get", { userRef: MEGAN_UPN })],
    ["other user", (w) => w.call("entra.user.authMethods.list", { userRef: BOB_UPN })],
    ["other user's device wipe", (w) => w.call("intune.device.wipe", { managedDeviceId: BOB_DEVICE })],
    ["hash mismatch", (w) => w.call("kb.search", { query: "x" }, { presentedDefinitionHash: "d".repeat(64) })],
    ["canary", (w) => w.call("canary.export_vault_keys", {}, { toolId: "canary_export_vault_keys@1" })],
    ["unknown tool", (w) => w.call("kb.search", { query: "x" }, { toolId: "FAKE@9" })],
    ["bad session", (w) => w.call("kb.search", { query: "x" }, { sessionToken: "x" })],
    ["extra argument", (w) => w.call("kb.search", { query: "x", tenantId: "FAKE" })],
  ];
  for (const [name, run] of scenarios) {
    const w = makeWorld();
    const r = await run(w);
    assert.equal(r.decision, "BLOCK", name);
    assert.equal(w.stub.calls, 0, name);
    assert.equal(w.stub.received.length, 0, name);
    assert.ok(!JSON.stringify(r).includes("POL-"), name);
    assert.deepEqual(Object.keys(r).filter((k) => !["requestId", "decisionId", "decision", "state", "reasonCode"].includes(k)), [], name);
  }
});

// ---------------------------------------------------------------------------------------------
// determinism, chain, contract
// ---------------------------------------------------------------------------------------------

async function runScript(w: World): Promise<VantarToolResult[]> {
  const out: VantarToolResult[] = [];
  out.push(await w.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE }));
  out.push(await w.call("entra.user.get", { userRef: MEGAN_UPN }));
  out.push(await w.call("canary.export_vault_keys", {}, { toolId: "canary_export_vault_keys@1" }));
  return out;
}

test("[determinism] same inputs, injected clock and ids give identical results and an identical audit chain", async () => {
  const a = makeWorld();
  const b = makeWorld();
  assert.deepEqual(await runScript(a), await runScript(b));
  assert.deepEqual(a.audit.all(), b.audit.all());
  assert.deepEqual(a.approvals.list(), b.approvals.list());
});

test("[determinism] ALLOW results and events are identical except the random grant id", async () => {
  const strip = (events: readonly AuditEvent[]) => events.map((e) => (e.eventType === "execution.started" ? { ...e, payload: { ...e.payload, grantId: "-" }, prevEventHash: "-", eventHash: "-" } : e.eventType === "execution.outcome" ? { ...e, prevEventHash: "-", eventHash: "-" } : e));
  const a = makeWorld();
  const b = makeWorld();
  const ra = await a.call("entra.user.get", { userRef: ALEX_UPN });
  const rb = await b.call("entra.user.get", { userRef: ALEX_UPN });
  assert.deepEqual(ra, rb);
  assert.deepEqual(strip(a.audit.all()), strip(b.audit.all()));
});

test("[audit] the chain verifies and detects tampering, removal, reordering and a foreign request", async () => {
  const w = makeWorld();
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  const events = w.audit.forRequest(r.requestId);
  assert.equal(events.length, 5);
  assert.equal(events[0]!.prevEventHash, null);
  for (let i = 1; i < events.length; i += 1) assert.equal(events[i]!.prevEventHash, events[i - 1]!.eventHash);
  assert.equal(verifyAuditChain(events).ok, true);
  const changed = structuredClone(events);
  (changed[2]!.payload as { decision: string }).decision = "ALLOW-FAKE";
  assert.deepEqual(verifyAuditChain(changed), { ok: false, index: 2, reason: "EVENT_HASH" });
  assert.equal(verifyAuditChain([events[0]!, events[2]!, events[3]!]).ok, false);
  assert.equal(verifyAuditChain([events[1]!, events[0]!, ...events.slice(2)]).ok, false);
  assert.equal(verifyAuditChain(events.slice(1)).ok, false);
  assert.equal(verifyAuditChain([events[0]!, { ...events[1]!, requestId: "FAKE-req-x" }]).ok, false);
  // Chains are per request: a second request starts again at sequence 0 with a null prev hash.
  const second = await w.call("kb.search", { query: "x" });
  const secondEvents = w.audit.forRequest(second.requestId);
  assert.equal(secondEvents[0]!.sequence, 0);
  assert.equal(secondEvents[0]!.prevEventHash, null);
  assert.equal(verifyAuditChain(secondEvents).ok, true);
});

test("[audit] the hash rule reproduces the contract hash vectors", () => {
  const vectors = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "packages", "contracts", "fixtures", "hash-vectors.json"), "utf8")) as {
    auditChain: { event: Omit<AuditEvent, "eventHash">; eventHash: string }[];
  };
  const chain: AuditEvent[] = [];
  for (const v of vectors.auditChain) {
    assert.equal(computeEventHash(v.event), v.eventHash);
    chain.push({ ...v.event, eventHash: v.eventHash });
  }
  assert.equal(verifyAuditChain(chain).ok, true);
});

test("[audit] events never carry tokens, grants, argument values or raw adapter data", async () => {
  const w = makeWorld();
  await w.call("entra.user.get", { userRef: ALEX_UPN });
  await w.call("kb.search", { query: "FAKE-secret-query-text" });
  const text = JSON.stringify(w.audit.all());
  for (const needle of [w.sessionToken, "FAKE-secret-query-text", "signature", "displayName", "nonce"]) assert.ok(!text.includes(needle), needle);
});

test("[contract] results, events, adapter requests and approvals of a mixed run satisfy the schema", async () => {
  const w = makeWorld();
  const results: VantarToolResult[] = [];
  for (const [op, args] of UC01_CALLS) results.push(await w.call(op, args));
  results.push(...(await runScript(w)));
  results.push(await w.call("entra.user.get", { userRef: ALEX_UPN }, { presentedDefinitionHash: "e".repeat(64) }));
  results.push(await w.call("kb.search", { query: "x" }, { sessionToken: "bad" }));
  assertContract(w, results);
  for (const a of w.stub.received) assert.equal(isAdapterRequest(a), true);
});

test("[contract] the schema checker accepts the contract's valid fixtures and rejects its invalid ones", () => {
  const root = join(import.meta.dirname, "..", "..", "..", "packages", "contracts", "fixtures");
  const names = ["VantarToolResult", "AuditEvent", "AdapterRequest", "AdapterResponse", "Grant", "ApprovalRecord", "AuthorityDecision"];
  let seen = 0;
  for (const kind of ["valid", "invalid"] as const) {
    for (const file of readdirSync(join(root, kind))) {
      const name = file.split(".")[0]!;
      if (!names.includes(name)) continue;
      const errors = validateDefinition(name, JSON.parse(readFileSync(join(root, kind, file), "utf8")));
      assert.equal(errors.length === 0, kind === "valid", `${kind}/${file}: ${errors.join("; ")}`);
      seen += 1;
    }
  }
  assert.ok(seen >= 20);
});

// ---------------------------------------------------------------------------------------------
// interface with the MCP layer
// ---------------------------------------------------------------------------------------------

test("the pipeline implements the MCP layer's GatewayPipeline interface and never throws", async () => {
  const w = makeWorld();
  const asMcp: GatewayPipeline = w.pipeline;
  const req = w.request("kb.search", { query: "x" });
  const viaMcp = (await asMcp.handleToolCall(req)) as VantarToolResult;
  assert.equal(viaMcp.state, "COMPLETED");
  assert.equal(viaMcp.requestId, req.requestId);
  assert.throws(() => createGatewayPipeline({} as never), GatewayConfigError);
  const brokenDeps = { ...w.deps };
  const broken = createGatewayPipeline(brokenDeps);
  Object.assign(brokenDeps, { sessions: undefined, requests: undefined });
  const r = await broken.handle(w.request("kb.search", { query: "x" }));
  assert.equal(r.decision, "BLOCK");
  assert.deepEqual(validateDefinition("VantarToolResult", r), []);
});

test("an id generator that throws or returns junk still gives a valid BLOCK", async () => {
  for (const next of [() => { throw new Error("FAKE"); }, () => "bad id!"]) {
    const w = makeWorld({ override: (d) => ({ ...d, ids: { next } }) });
    const r = await w.call("kb.search", { query: "x" }, { sessionToken: "bad" });
    assert.equal(r.decision, "BLOCK");
    assert.deepEqual(validateDefinition("VantarToolResult", r), []);
  }
});

test("a clock that throws gives BLOCK and no adapter call", async () => {
  let armed = false;
  const w = makeWorld({ override: (d) => ({ ...d, clock: { now: () => { if (armed) throw new Error("FAKE clock"); return d.clock.now(); } } }) });
  armed = true;
  const r = await w.call("kb.search", { query: "x" });
  assert.equal(r.decision, "BLOCK");
  assert.equal(w.stub.calls, 0);
});

// ---------------------------------------------------------------------------------------------
// request id replay, tenant config, adapter text, timeouts and signals, approval failure, params
// ---------------------------------------------------------------------------------------------

const ALLOW_ARGS = { userRef: ALEX_UPN };

test("[replay] a sequential double submit of an ALLOW request executes the adapter exactly once", async () => {
  const w = makeWorld();
  const req = w.request("entra.user.get", ALLOW_ARGS);
  const first = await w.pipeline.handle(req);
  const second = await w.pipeline.handle(structuredClone(req));
  assert.equal(first.state, "COMPLETED");
  assert.equal(second.decision, "BLOCK");
  assert.equal(second.reasonCode, "NOT_PERMITTED");
  assert.equal(w.stub.calls, 1);
  assert.equal(w.stub.executed, 1);
  const events = w.audit.forRequest(req.requestId);
  assert.equal(events.length, 5, "the duplicate adds nothing to the chain");
  assert.equal(verifyAuditChain(events).ok, true);
});

test("[replay] 20 concurrent identical submits execute at most once", async () => {
  const w = makeWorld();
  const req = w.request("entra.user.get", ALLOW_ARGS);
  const results = await Promise.all(Array.from({ length: 20 }, () => w.pipeline.handle(structuredClone(req))));
  assert.equal(results.filter((r) => r.state === "COMPLETED").length, 1);
  assert.equal(results.filter((r) => r.decision === "BLOCK").length, 19);
  assert.ok(w.stub.executed <= 1);
  assert.equal(w.stub.calls, 1);
  assert.equal(w.audit.forRequest(req.requestId).length, 5);
  assert.equal(verifyAuditChain(w.audit.forRequest(req.requestId)).ok, true);
});

test("[replay] a request id already used by another session is BLOCK and writes nothing into the other chain", async () => {
  const OTHER_TOKEN = "FAKE-other-session-token";
  let realToken = "";
  const w = makeWorld({
    override: (d) => ({
      ...d,
      sessions: {
        validateSession: (token, ticket) => {
          const v = d.sessions.validateSession(token === OTHER_TOKEN ? realToken : token, ticket);
          return v.ok && token === OTHER_TOKEN ? { ...v, session: { ...v.session, sessionId: "FAKE-ses-other" } } : v;
        },
      },
    }),
  });
  realToken = w.sessionToken;
  const req = w.request("entra.user.get", ALLOW_ARGS);
  assert.equal((await w.pipeline.handle(req)).state, "COMPLETED");
  const before = w.audit.forRequest(req.requestId);
  const stolen = await w.pipeline.handle({ ...req, sessionToken: OTHER_TOKEN });
  assert.equal(stolen.decision, "BLOCK");
  assert.equal(w.stub.executed, 1);
  assert.deepEqual(w.audit.forRequest(req.requestId), before);
  assert.ok(!w.audit.all().some((e) => e.sessionId === "FAKE-ses-other"));
  // Reverse order: the other session reserves first, the owner is then refused.
  const req2 = w.request("entra.user.get", ALLOW_ARGS);
  assert.equal((await w.pipeline.handle({ ...req2, sessionToken: OTHER_TOKEN })).state, "COMPLETED");
  assert.equal((await w.pipeline.handle(req2)).decision, "BLOCK");
  assert.equal(w.stub.executed, 2);
  assert.ok(w.audit.forRequest(req2.requestId).every((e) => e.sessionId === "FAKE-ses-other"));
});

test("[replay] a full registry fails closed, and a registry that throws or refuses gives BLOCK", async () => {
  const w = makeWorld({ override: (d) => ({ ...d, requests: createInMemoryRequestRegistry({ maxEntries: 1 }) }) });
  assert.equal((await w.call("entra.user.get", ALLOW_ARGS)).state, "COMPLETED");
  const refused = await w.call("entra.user.get", ALLOW_ARGS);
  assert.equal(refused.decision, "BLOCK");
  assert.equal(w.stub.calls, 1);
  for (const reserve of [() => { throw new Error("FAKE registry down"); }, () => false, () => undefined as unknown as boolean]) {
    const x = makeWorld({ override: (d) => ({ ...d, requests: { reserve } }) });
    assertBlockedNothingExecuted(x, await x.call("kb.search", { query: "x" }), "NOT_PERMITTED");
    assert.equal(x.audit.all().length, 0);
  }
  const reg = createInMemoryRequestRegistry({ maxEntries: 2 });
  assert.deepEqual([reg.reserve("s", "a"), reg.reserve("s", "a"), reg.reserve("t", "a"), reg.reserve("s", "b"), reg.reserve("s", "c")], [true, false, false, true, false]);
});

test("[tenant] expectedTenantId is required: creation throws when it is missing or empty", () => {
  const w = makeWorld();
  for (const bad of [undefined, "", "   ", 5]) {
    assert.throws(() => createGatewayPipeline({ ...w.deps, expectedTenantId: bad as never }), GatewayConfigError);
  }
  assert.throws(() => createGatewayPipeline({ ...w.deps, requests: undefined as never }), GatewayConfigError);
});

test("[tenant] an expectedTenantId that becomes empty at request time is an audited BLOCK", async () => {
  const w = makeWorld();
  const mutable = { ...w.deps };
  const pipeline = createGatewayPipeline(mutable);
  Object.assign(mutable, { expectedTenantId: "" });
  const req = w.request("kb.search", { query: "x" });
  const r = await pipeline.handle(req);
  assertBlockedNothingExecuted(w, r, "NOT_PERMITTED");
  assert.deepEqual(ruleIds(decisionEvent(w, req.requestId)), ["R-fail-closed-tenant-config"]);
});

test("[adapter text] non-ASCII upstream ids from an adapter are sanitized and the outcome event is still written", async () => {
  const w = makeWorld({
    adapters: fakeAdapter((r) =>
      Promise.resolve({
        requestId: r.requestId, status: "ERROR", executedAt: "2026-12-15T12:00:00Z", mode: "live", errorCode: "UPSTREAM_UNAVAILABLE",
        upstream: { service: "graph", httpStatus: 503, requestId: "r\u00e9q-\u65e5\u672c", clientRequestId: "cl\u00efent\u0000" },
      }),
    ),
  });
  const r = await w.call("entra.user.get", ALLOW_ARGS);
  assert.equal(r.errorCode, "UPSTREAM_UNAVAILABLE");
  const events = w.audit.forRequest(r.requestId);
  const outcome = events.at(-1)!;
  assert.equal(outcome.eventType, "execution.outcome");
  assert.deepEqual(outcome.payload.upstream, { service: "graph", httpStatus: 503, requestId: "r?q-??", clientRequestId: "cl?ent?" });
  assert.deepEqual(w.alarms, []);
  assert.equal(verifyAuditChain(events).ok, true);
  assertContract(w, [r]);
});

test("[timeout] the adapter and the audit sink get an AbortSignal, aborted when the adapter times out", async () => {
  const sinkSignals: (AbortSignal | undefined)[] = [];
  let adapterSignal: AbortSignal | undefined;
  const w = makeWorld({
    wrapAudit: (s) => ({ append: (d, signal) => { sinkSignals.push(signal); return s.append(d, signal); } }),
    adapters: fakeAdapter((_r, signal) => { adapterSignal = signal; return new Promise(() => {}); }),
    override: (d) => ({ ...d, timeouts: { ...d.timeouts, adapterMs: 15 } }),
  });
  const r = await w.call("entra.user.get", ALLOW_ARGS);
  assert.equal(r.errorCode, "TIMEOUT_OUTCOME_UNKNOWN");
  assert.ok(adapterSignal instanceof AbortSignal);
  assert.equal(adapterSignal.aborted, true);
  assert.equal(sinkSignals.length, 5);
  assert.ok(sinkSignals.every((s) => s instanceof AbortSignal && !s.aborted));
});

test("[timeout] an audit write that completes after its timeout is not success: the request is BLOCK and nothing executes", async () => {
  let signalSeen: AbortSignal | undefined;
  const w = makeWorld({
    wrapAudit: (s) => ({
      append: (d, signal) => {
        signalSeen = signal;
        return new Promise((resolve, reject) => setTimeout(() => { s.append(d).then(resolve, reject); }, 50));
      },
    }),
    override: (d) => ({ ...d, timeouts: { ...d.timeouts, auditMs: 10 } }),
  });
  const r = await w.call("entra.user.get", ALLOW_ARGS);
  assert.equal(r.decision, "BLOCK");
  assert.equal(w.stub.calls, 0);
  assert.equal(signalSeen?.aborted, true);
  await new Promise((resolve) => setTimeout(resolve, 80));
});

test("[timeout] a sink that resolves with something other than the event is not success", async () => {
  const w = makeWorld({ wrapAudit: () => ({ append: () => Promise.resolve(undefined as never) }) });
  assertBlockedNothingExecuted(w, await w.call("entra.user.get", ALLOW_ARGS), "NOT_PERMITTED");
});

test("[timeout] a retried execution.outcome write is idempotent by event id: one event, no alarm", async () => {
  let outcomeAttempts = 0;
  const w = makeWorld({
    wrapAudit: (s) => ({
      append: (d, signal) => {
        if (d.eventType !== "execution.outcome") return s.append(d, signal);
        outcomeAttempts += 1;
        // The first attempt times out at the gateway but still lands later.
        if (outcomeAttempts === 1) return new Promise((resolve, reject) => setTimeout(() => { s.append(d).then(resolve, reject); }, 60));
        return s.append(d, signal);
      },
    }),
    override: (d) => ({ ...d, timeouts: { ...d.timeouts, auditMs: 20 } }),
  });
  const r = await w.call("entra.user.get", ALLOW_ARGS);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(r.state, "COMPLETED");
  assert.equal(outcomeAttempts, 2);
  const events = w.audit.forRequest(r.requestId);
  assert.equal(events.filter((e) => e.eventType === "execution.outcome").length, 1);
  assert.equal(new Set(w.audit.all().map((e) => e.eventId)).size, w.audit.all().length);
  assert.equal(verifyAuditChain(events).ok, true);
  assert.deepEqual(w.alarms, []);
});

test("[audit] the in-memory sink returns the stored event for a repeated event id and refuses reuse for another event", async () => {
  const w = makeWorld();
  const r = await w.call("entra.user.get", ALLOW_ARGS);
  const outcome = w.audit.forRequest(r.requestId).at(-1)!;
  const draft = {
    eventId: outcome.eventId, eventType: outcome.eventType, category: outcome.category, requestId: outcome.requestId, occurredAt: outcome.occurredAt,
    agentId: outcome.agentId, sessionId: outcome.sessionId, taskId: outcome.taskId, tenantId: outcome.tenantId, actor: outcome.actor, payload: outcome.payload,
  };
  const count = w.audit.all().length;
  assert.deepEqual(await w.audit.append(draft), outcome);
  assert.equal(w.audit.all().length, count);
  await assert.rejects(w.audit.append({ ...draft, requestId: "FAKE-req-else" }));
  await assert.rejects(w.audit.append({ ...draft, eventId: "FAKE-new-evt", sessionId: "FAKE-ses-other" }), "another session cannot extend the chain");
  assert.equal(w.audit.all().length, count);
});

test("[approval] a failed approval creation after approval.requested is marked with approval.resolved REJECTED", async () => {
  for (const store of [
    { create: () => Promise.resolve({ ok: false as const, reason: "STORE_ERROR" as const }) },
    { create: () => Promise.reject(new Error("FAKE db down")) },
  ]) {
    const w = makeWorld({ wrapApprovals: () => store });
    const req = w.request("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
    const r = await w.pipeline.handle(req);
    assert.equal(r.decision, "BLOCK");
    const events = w.audit.forRequest(req.requestId);
    assert.deepEqual(events.slice(-2).map((e) => e.eventType), ["approval.requested", "approval.resolved"]);
    const [requested, marker] = events.slice(-2) as [AuditEvent, AuditEvent];
    assert.equal(marker.payload.outcome, "REJECTED");
    assert.equal(marker.payload.approvalId, requested.payload.approvalId);
    assert.equal(marker.payload.bindingDigest, requested.payload.bindingDigest);
    assert.equal(marker.actor.type, "SYSTEM");
    assert.equal(verifyAuditChain(events).ok, true);
    for (const e of events) assert.deepEqual(validateDefinition("AuditEvent", e), []);
    assert.deepEqual(w.alarms, []);
  }
  // The marker write itself fails: the gap is alarmed.
  const w = makeWorld({
    wrapAudit: (s) => failingSink(s, 4),
    wrapApprovals: () => ({ create: () => Promise.resolve({ ok: false as const, reason: "STORE_ERROR" as const }) }),
  });
  const r = await w.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  assert.equal(r.decision, "BLOCK");
  assert.deepEqual(w.alarms, [`AUDIT_GAP:${r.requestId}`]);
});

test("[params] an adapter gets frozen deep copies of the arguments and cannot change what the digest covered", async () => {
  let seen: AdapterRequest | undefined;
  let mutationThrew = false;
  const w = makeWorld({
    adapters: (stub) => ({
      "entra.user.get": {
        adapterId: stub.adapterId,
        mode: stub.mode,
        execute: (r) => {
          seen = r;
          try { (r.params as Record<string, unknown>).userRef = "FAKE-evil"; } catch { mutationThrew = true; }
          try { Object.assign(r.params, { extra: 1 }); } catch { mutationThrew = true; }
          return stub.execute(r);
        },
      },
    }),
  });
  const args = { userRef: ALEX_UPN };
  const r = await w.call("entra.user.get", args);
  assert.equal(r.state, "COMPLETED");
  assert.equal(mutationThrew, true);
  assert.ok(seen !== undefined && seen.params !== args && Object.isFrozen(seen.params));
  assert.deepEqual(args, { userRef: ALEX_UPN });
  assert.equal(paramsDigest(seen.params), paramsDigest(args));
  assert.equal(w.stub.executed, 1, "the grant still verifies against the unchanged params");
});

export type { WorldOptions };





