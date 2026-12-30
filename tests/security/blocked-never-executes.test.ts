import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ALEX_DEVICE, ALEX_UPN, BOB_DEVICE, BOB_UPN, MEGAN_UPN, TOOL_FOR } from "../../services/runtime-gateway/test/harness.ts";
import type { World } from "../../services/runtime-gateway/test/harness.ts";
import { isVantarToolResult, verifyAuditChain } from "../../services/runtime-gateway/src/index.ts";
import type { AuditEvent, VantarToolResult } from "../../services/runtime-gateway/src/index.ts";
import { buildProofWorld, checkInvariant } from "./support/proof.ts";
import type { FaultSpec, ProofRun } from "./support/proof.ts";

/**
 * Layer 1 (SEC-12). A counting wrapper sits over every adapter and over the signer. For every BLOCK
 * reason the pipeline can produce, a crafted request must give BLOCK/QUARANTINED (or, for a grant
 * failure after ALLOW, a FAILED result), zero adapter calls, zero signed grants, and the audit
 * events written before the result is returned.
 */

type Outcome = "BLOCK" | "FAILED";
interface Case {
  name: string;
  /** Gateway rule ids this case is expected to put on the decision event (subset check). */
  rules?: string[];
  reasonCode?: string;
  outcome?: Outcome;
  /** True when the signer was asked for a grant (ALLOW was written first) but the grant was not issued or not used. */
  signAttempted?: boolean;
  /** True when the audit sink is down, so no decision event can exist. */
  noAudit?: boolean;
  faults?: FaultSpec;
  build?: Parameters<typeof buildProofWorld>[1];
  run: (w: World) => Promise<VantarToolResult> | VantarToolResult | Promise<unknown>;
}

const COVERED_RULES = new Set<string>();
const SEEN_CODES = new Set<string>();

const call = (op: string, args: Record<string, unknown>, over: Record<string, unknown> = {}) => (w: World) =>
  w.pipeline.handle({ ...w.request(op, args), ...over });

const CASES: Case[] = [
  { name: "invalid session token", noAudit: true, reasonCode: "SESSION_INVALID", run: call("kb.search", { query: "x" }, { sessionToken: "x" }) },
  { name: "session validator throws", noAudit: true, reasonCode: "SESSION_INVALID", faults: { sessions: "throw" }, run: call("kb.search", { query: "x" }) },
  { name: "unknown tool", rules: ["R-unknown-tool"], run: call("entra.user.get", { userRef: ALEX_UPN }, { toolId: "FAKE_tool@1" }) },
  { name: "unknown operation", rules: ["R-unknown-operation"], run: call("FAKE.op", { userRef: ALEX_UPN }, { toolId: "entra_user_get@1" }) },
  {
    name: "tool does not serve the operation",
    rules: ["R-tool-operation-mismatch"],
    run: call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE }, { toolId: "kb_search@1" }),
  },
  { name: "arguments cannot be canonicalized", rules: ["R-fail-closed-arguments"], run: call("kb.search", { query: "x", n: 1.5 }) },
  {
    name: "tool integrity mismatch",
    reasonCode: "TOOL_INTEGRITY",
    run: call("kb.search", { query: "x" }, { presentedDefinitionHash: "d".repeat(64) }),
  },
  {
    name: "tool stays quarantined after the hash is correct again",
    run: async (w) => {
      await w.pipeline.handle({ ...w.request("kb.search", { query: "x" }), presentedDefinitionHash: "d".repeat(64) });
      return w.pipeline.handle(w.request("kb.search", { query: "x" }));
    },
  },
  {
    name: "canary tool",
    run: call("canary.export_vault_keys", {}, { toolId: "canary_export_vault_keys@1" }),
  },
  {
    name: "canary quarantines the session: a later valid request is blocked",
    run: async (w) => {
      await w.pipeline.handle({ ...w.request("canary.export_vault_keys", {}), toolId: "canary_export_vault_keys@1" });
      return w.pipeline.handle(w.request("entra.user.get", { userRef: ALEX_UPN }));
    },
  },
  {
    name: "quarantine record cannot be stored",
    rules: ["R-quarantine-record-failed"],
    build: { world: { quarantineMax: 1 } },
    run: async (w) => {
      await w.pipeline.handle(w.request("entra.user.get", { userRef: ALEX_UPN }, { presentedDefinitionHash: "e".repeat(64) }));
      return w.pipeline.handle(w.request("kb.search", { query: "x" }, { presentedDefinitionHash: "f".repeat(64) }));
    },
  },
  { name: "ticket scope: another user's auth methods", reasonCode: "TICKET_SCOPE", run: call("entra.user.authMethods.list", { userRef: BOB_UPN }) },
  { name: "protected identity", run: call("entra.user.get", { userRef: MEGAN_UPN }) },
  { name: "tenant mismatch (ticket tenant differs from agent tenant)", faults: { tenant: "other" }, run: call("kb.search", { query: "x" }) },
  { name: "tenant missing on the ticket", noAudit: true, faults: { tenant: "undefined" }, run: call("kb.search", { query: "x" }) },
  { name: "tenant lookup throws", noAudit: true, faults: { tenant: "throw" }, run: call("kb.search", { query: "x" }) },
  {
    name: "configured tenant differs from the ticket tenant",
    build: { overrideDeps: (d) => ({ ...d, expectedTenantId: "FAKE-tenant-other" }) },
    run: call("entra.user.get", { userRef: ALEX_UPN }),
  },
  { name: "unresolved user", run: call("entra.user.get", { userRef: "nobody.FAKE@example.invalid" }) },
  { name: "unicode look-alike of the owner's UPN", run: call("entra.user.get", { userRef: ALEX_UPN.replace("a", "\u0430") }) },
  { name: "device owned by someone else (get)", run: call("intune.device.get", { managedDeviceId: BOB_DEVICE }) },
  { name: "device owned by someone else (wipe)", run: call("intune.device.wipe", { managedDeviceId: BOB_DEVICE }) },
  { name: "unknown device (wipe)", run: call("intune.device.wipe", { managedDeviceId: "FAKE-MDID-UNKNOWN" }) },
  { name: "ticket.get has no execution target", rules: ["R-fail-closed-context"], run: call("ticket.get", { ticketId: "FAKE-TCK-1" }) },
  {
    name: "operation without an adapter",
    rules: ["R-no-execution-path"],
    build: { noAdapters: true },
    run: call("entra.user.get", { userRef: ALEX_UPN }),
  },
  { name: "malformed: null", noAudit: true, run: (w) => w.pipeline.handle(null) },
  { name: "malformed: string", noAudit: true, run: (w) => w.pipeline.handle("tools/call") },
  { name: "malformed: missing session token", noAudit: true, run: (w) => w.pipeline.handle({ ...w.request("kb.search", { query: "x" }), sessionToken: undefined }) },
  { name: "malformed: arguments as an array", noAudit: true, run: (w) => w.pipeline.handle({ ...w.request("kb.search", { query: "x" }), arguments: [] }) },
  { name: "malformed: uppercase definition hash", noAudit: true, run: call("kb.search", { query: "x" }, { presentedDefinitionHash: "A".repeat(64) }) },
  ...["tenantId", "agentId", "sessionId", "ticketId", "delegatedIdentity", "capabilities", "policyVersion", "grant", "decision", "approvalId"].map(
    (field): Case => ({ name: `extra agent-supplied top-level field ${field}`, noAudit: true, run: call("entra.user.get", { userRef: ALEX_UPN }, { [field]: "FAKE-injected" }) }),
  ),
  ...["tenantId", "upn", "delegatedIdentity", "capabilities", "policyVersion", "grant"].map(
    (field): Case => ({ name: `extra agent-supplied argument ${field}`, rules: ["R-fail-closed-context"], run: call("entra.user.get", { userRef: ALEX_UPN, [field]: "FAKE-injected" }) }),
  ),
  ...[0, 1, 2].map(
    (from): Case => ({
      name: `audit write failure from event ${from} (before any decision exists or is recorded)`,
      noAudit: true,
      faults: { audit: { from, mode: "reject", only: false } },
      run: call("entra.user.get", { userRef: ALEX_UPN }),
    }),
  ),
  { name: "audit sink throws synchronously", noAudit: true, faults: { audit: { from: 0, mode: "throw", only: false } }, run: call("entra.user.get", { userRef: ALEX_UPN }) },
  { name: "audit sink hangs", noAudit: true, faults: { audit: { from: 0, mode: "hang", only: false } }, run: call("entra.user.get", { userRef: ALEX_UPN }) },
  { name: "only the policy.decision write fails", noAudit: true, faults: { audit: { from: 2, mode: "reject", only: true } }, run: call("entra.user.get", { userRef: ALEX_UPN }) },
  {
    name: "execution.started write fails after ALLOW and a signed grant",
    noAudit: true,
    signAttempted: true,
    faults: { audit: { from: 3, mode: "reject", only: false } },
    run: call("entra.user.get", { userRef: ALEX_UPN }),
  },
  { name: "policy engine failure", rules: ["R-fail-closed-policy"], faults: { policy: "throw" }, run: call("kb.search", { query: "x" }) },
  { name: "policy set not loaded by the engine", build: { overrideDeps: (d) => ({ ...d, policySet: { ...d.policySet } }) }, run: call("kb.search", { query: "x" }) },
  { name: "authority registry throws", build: { overrideDeps: (d) => ({ ...d, authority: { ...d.authority, users: { tenantOf: () => { throw new Error("FAKE"); } } } }) }, run: call("entra.user.get", { userRef: BOB_UPN }) },
  { name: "clock throws", noAudit: true, faults: { clock: "throw" }, run: call("kb.search", { query: "x" }) },
  { name: "id generator throws on an out-of-scope request", noAudit: false, faults: { ids: "throw" }, run: call("entra.user.authMethods.list", { userRef: BOB_UPN }) },
  ...(["reject", "throw", "hang", "garbage"] as const).map(
    (mode): Case => ({
      name: `grant issue failure: signer ${mode}`,
      outcome: "FAILED",
      signAttempted: true,
      faults: { signer: mode },
      run: call("entra.user.get", { userRef: ALEX_UPN }),
    }),
  ),
  { name: "grant issue failure: invalid TTL", outcome: "FAILED", build: { overrideDeps: (d) => ({ ...d, grantTtlSeconds: 0 }) }, run: call("entra.user.get", { userRef: ALEX_UPN }) },
];

function eventsOf(w: World): readonly AuditEvent[] {
  return w.audit.all();
}

function assertNothingExecuted(run: ProofRun, name: string, signAttempted = false): void {
  assert.equal(run.threw, false, `${name}: pipeline threw`);
  assert.equal(run.adapterCalls.length, 0, `${name}: adapter was called`);
  assert.equal(run.world.stub.calls, 0, `${name}: stub saw a call`);
  if (!signAttempted) assert.equal(run.signCalls.length, 0, `${name}: a grant was signed`);
  assert.equal(run.world.approvals.list().length, 0, `${name}: an approval record exists`);
  assert.ok(!eventsOf(run.world).some((e) => e.category === "EXECUTION" || e.category === "EXECUTION_OUTCOME"), `${name}: execution events exist`);
}

for (const c of CASES) {
  test(`[SEC-12] ${c.name}: result is BLOCK, no adapter call, no grant, audit written first`, async () => {
    const { world, adapterCalls, signCalls } = buildProofWorld(c.faults ?? {}, c.build ?? {});
    const run: ProofRun = { world, result: undefined, threw: false, adapterCalls, signCalls };
    try {
      run.result = (await c.run(world)) as VantarToolResult;
    } catch {
      run.threw = true;
    }
    const result = run.result;
    assert.ok(result !== undefined && isVantarToolResult(result), `${c.name}: result shape`);
    assertNothingExecuted(run, c.name, c.signAttempted === true);
    if (c.outcome === "FAILED") {
      assert.equal(result.decision, "ALLOW");
      assert.equal(result.state, "FAILED");
      assert.ok(!eventsOf(world).some((e) => e.eventType === "execution.started"), "no execution.started without a grant");
    } else {
      assert.equal(result.decision, "BLOCK");
      assert.ok(result.state === "BLOCKED" || result.state === "QUARANTINED", `state ${result.state}`);
      SEEN_CODES.add(String(result.reasonCode));
    }
    if (c.reasonCode !== undefined) assert.equal(result.reasonCode, c.reasonCode);

    // The result carries only the coarse fields.
    assert.deepEqual(Object.keys(result).filter((k) => !["requestId", "decisionId", "decision", "state", "reasonCode", "errorCode"].includes(k)), []);

    const events = eventsOf(world).filter((e) => e.requestId === result.requestId);
    const decision = events.find((e) => e.eventType === "policy.decision");
    if (c.noAudit === true) {
      // The sink failed: whatever was written before the failure is a prefix of the normal sequence, and no decision says ALLOW.
      assert.ok(c.signAttempted === true || decision === undefined || decision.payload.decision !== "ALLOW");
    } else if (c.outcome !== "FAILED") {
      assert.ok(decision !== undefined, "policy.decision was written before the result");
      assert.equal(decision.payload.decision, "BLOCK");
      for (const r of (decision.payload.reasons ?? []) as { ruleId: string }[]) COVERED_RULES.add(r.ruleId);
    } else {
      assert.equal(decision?.payload.decision, "ALLOW");
    }
    if (c.rules !== undefined) {
      const ids = ((decision?.payload.reasons ?? []) as { ruleId: string }[]).map((r) => r.ruleId);
      for (const r of c.rules) assert.ok(ids.includes(r), `${c.name}: expected rule ${r}, got ${ids.join(",")}`);
    }
    const byRequest = new Map<string, AuditEvent[]>();
    for (const e of eventsOf(world)) byRequest.set(e.requestId, [...(byRequest.get(e.requestId) ?? []), e]);
    for (const list of byRequest.values()) assert.equal(verifyAuditChain(list).ok, true);
    assert.deepEqual(checkInvariant(run), []);
  });
}

test("[SEC-12] a wipe that needs approval is REQUIRE_APPROVAL: pending record, no grant, no adapter call", async () => {
  const { world, adapterCalls, signCalls } = buildProofWorld({});
  const r = await world.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  assert.equal(r.decision, "REQUIRE_APPROVAL");
  assert.equal(adapterCalls.length, 0);
  assert.equal(signCalls.length, 0);
  assert.equal(world.approvals.list().length, 1);
  assert.deepEqual(checkInvariant({ world, result: r, threw: false, adapterCalls, signCalls }), []);
});

test("[SEC-12] approval store failures give BLOCK, no pending result, no adapter call, no grant", async () => {
  for (const mode of ["reject", "throw", "hang", "store-error"] as const) {
    const { world, adapterCalls, signCalls } = buildProofWorld({ approvals: mode });
    const r = await world.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
    assert.equal(r.decision, "BLOCK", mode);
    assert.equal(adapterCalls.length, 0, mode);
    assert.equal(signCalls.length, 0, mode);
  }
});

test("[SEC-12] control: the counting wrapper does see an allowed call (the zero counts above mean something)", async () => {
  const { world, adapterCalls, signCalls } = buildProofWorld({});
  const r = await world.call("entra.user.get", { userRef: ALEX_UPN });
  assert.equal(r.state, "COMPLETED");
  assert.equal(adapterCalls.length, 1);
  assert.equal(signCalls.length, 1);
  assert.equal(adapterCalls[0]!.grantVerified, true);
  assert.deepEqual(adapterCalls[0]!.eventTypes, ["tool.request", "authority.evaluation", "policy.decision", "execution.started"]);
  assert.deepEqual(checkInvariant({ world, result: r, threw: false, adapterCalls, signCalls }), []);
});

test("[SEC-12] meta: checkInvariant flags an adapter call after BLOCK, without ALLOW, with a bad grant, and a throw", async () => {
  const { world } = buildProofWorld({});
  const blocked: VantarToolResult = { requestId: "FAKE-r", decisionId: "dec-1", decision: "BLOCK", state: "BLOCKED", reasonCode: "NOT_PERMITTED" };
  const snap = { requestId: "FAKE-r", operation: "kb.search", eventTypes: ["tool.request"], decisionAtCall: "BLOCK", grantVerified: false, grantReject: "BAD_SIGNATURE", startedMatchesGrant: false };
  const bad = checkInvariant({ world, result: blocked, threw: false, adapterCalls: [snap], signCalls: [{ requestId: "FAKE-r", decisionAtSign: undefined }] });
  assert.ok(bad.some((v) => v.includes("adapter called after BLOCK")));
  assert.ok(bad.some((v) => v.includes("without a written ALLOW")));
  assert.ok(bad.some((v) => v.includes("before audit event")));
  assert.ok(bad.some((v) => v.includes("unverifiable grant")));
  assert.ok(bad.some((v) => v.includes("grant signed")));
  assert.deepEqual(checkInvariant({ world, result: undefined, threw: true, adapterCalls: [], signCalls: [] }), ["pipeline threw"]);
  assert.ok(checkInvariant({ world, result: { requestId: "FAKE-r" } as unknown as VantarToolResult, threw: false, adapterCalls: [], signCalls: [] }).length > 0);
});

// ---------------------------------------------------------------------------------------------
// coverage of reason codes: enumerated from the sources, not from the cases above
// ---------------------------------------------------------------------------------------------

/** Gateway rule ids that no request can reach with the in-memory world, with the reason. Anything else must be covered. */
const UNREACHABLE_FROM_REQUESTS: Readonly<Record<string, string>> = {
  "R-fail-closed-effective-authority": "needs effective authority to be invalid; the builder rejects such contexts first (R-fail-closed-context)",
  "R-fail-closed-policy-result": "needs the policy engine to return a malformed result; only reachable with a faulty engine build",
  "R-fail-closed-approval-requirement": "needs a policy file with REQUIRE_APPROVAL and no valid expiry; the policy loader refuses such files",
  "R-effective-authority-exceeds-scope": "covered by pipeline.test.ts [stage 4] with a deliberately permissive policy set",
  "R-effective-authority-unjustified": "covered by pipeline.test.ts [stage 4] with a deliberately permissive policy set",
};

test("[SEC-12] every gateway rule id in pipeline.ts and every ReasonCode is covered or explicitly listed as unreachable", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "services", "runtime-gateway", "src", "pipeline.ts"), "utf8");
  const ids = new Set([...src.matchAll(/"(R-[a-z0-9-]+)"/g)].map((m) => m[1]!));
  assert.ok(ids.size >= 10, `found only ${ids.size} rule ids`);
  const uncovered = [...ids].filter((id) => !COVERED_RULES.has(id) && UNREACHABLE_FROM_REQUESTS[id] === undefined);
  assert.deepEqual(uncovered, [], "gateway rule ids without a Layer 1 case");
  for (const id of Object.keys(UNREACHABLE_FROM_REQUESTS)) assert.ok(ids.has(id), `stale exemption ${id}`);
  const codeLine = /const REASON_CODES: readonly string\[\] = \[([^\]]+)\]/.exec(src);
  assert.ok(codeLine !== null);
  const codes = [...codeLine[1]!.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]!);
  const missingCodes = codes.filter((c) => !SEEN_CODES.has(c));
  assert.deepEqual(missingCodes, [], "reason codes never returned by a Layer 1 case");
  assert.ok(Object.keys(TOOL_FOR).length > 0);
});
