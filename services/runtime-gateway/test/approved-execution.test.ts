import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryUsedGrantStore, formatTimestamp, issueGrant, paramsDigest } from "../../../packages/grants/src/index.ts";
import type { Signer } from "../../../packages/grants/src/index.ts";
import { loadPolicySet } from "../../policy-engine/src/index.ts";
import { ALL_POLICIES } from "../../policy-engine/test/fixtures.ts";
import { InMemoryAttemptStore, createWipeHandler } from "../../execution-adapters/intune/src/index.ts";
import { createApprovedExecution, createInMemoryApprovalStateStore, verifyAuditChain } from "../src/index.ts";
import type { ApprovedExecutionDeps, AuditSink, ExecutionAdapter, RequestSnapshot, VantarToolResult } from "../src/index.ts";
import { ALEX_DEVICE, ALEX_OID, ALEX_UPN, APPROVED_HASH, BOB_DEVICE, TENANT, VERSION, makeWorld } from "./harness.ts";
import { validateDefinition } from "./schema-check.ts";
const SAM = "FAKE-sam.approver@example.invalid";
const PENDING_RULE_SECONDS = 7 * 24 * 3600 * 1000;
interface Options {
  adapter?: ExecutionAdapter;
  failAudit?: ReadonlySet<string>;
  args?: Record<string, unknown>;
}
/** Wipe request through the real gateway pipeline (REQUIRE_APPROVAL), then the A-042 handler on top of the same stores. */
async function setup(options: Options = {}) {
  const failAudit = new Set<string>(options.failAudit ?? []);
  const w = makeWorld({
    wrapAudit: (sink): AuditSink => ({
      append: (d, s) => (failAudit.has(d.eventType) ? Promise.reject(new Error("FAKE audit down")) : sink.append(d, s)),
    }),
  });
  const req = w.request("intune.device.wipe", options.args ?? { managedDeviceId: ALEX_DEVICE });
  const pending = await w.pipeline.handle(req);
  assert.equal(pending.state, "PENDING_APPROVAL");
  const approvalId = pending.approvalId!;
  const ruleIds = w.audit
    .forRequest(req.requestId)
    .filter((e) => e.eventType === "policy.decision")
    .flatMap((e) => (e.payload.reasons as { ruleId: string }[]).map((r) => r.ruleId));
  const state = createInMemoryApprovalStateStore(w.approvals);
  const devices = new Map([
    [ALEX_DEVICE, { managedDeviceId: ALEX_DEVICE, deviceName: "FAKE-LT-884", ownerObjectId: ALEX_OID, tenantId: TENANT }],
    [BOB_DEVICE, { managedDeviceId: BOB_DEVICE, deviceName: "FAKE-LT-1", ownerObjectId: "FAKE-OBJ-BOB", tenantId: TENANT }],
  ]);
  const live = { policySet: w.deps.policySet, tenant: TENANT, hashes: new Map(Object.entries(APPROVED_HASH)) as Map<string, string> };
  const snapshots = new Map<string, RequestSnapshot>([[approvalId, { toolId: req.toolId, arguments: structuredClone(req.arguments), ruleIds }]]);
  let signed = 0;
  const signer: Signer = {
    keyId: w.signer.keyId,
    sign: (b) => {
      signed += 1;
      return w.signer.sign(b);
    },
    verify: (b, m) => w.signer.verify(b, m),
  };
  const adapters = options.adapter === undefined ? w.deps.adapters : { ...w.deps.adapters, "intune.device.wipe": options.adapter };
  const deps: ApprovedExecutionDeps = {
    clock: w.clock,
    ids: w.ids,
    ticketTenant: () => live.tenant,
    tools: w.deps.tools,
    pins: w.deps.pins,
    quarantine: w.quarantine,
    authority: { ...w.deps.authority, testDevices: { get: (id) => devices.get(id) } },
    get policySet() {
      return live.policySet;
    },
    expectedTenantId: TENANT,
    audit: w.deps.audit,
    adapters,
    signer,
    grantTtlSeconds: 30,
    timeouts: { auditMs: 200, grantMs: 200, approvalMs: 200, adapterMs: 200 },
    onAlarm: (code, id) => void w.alarms.push(`${code}:${id}`),
    approvals: state,
    sessions: w.sessionStore,
    snapshots: { get: (id) => snapshots.get(id) },
    presentedDefinitionHash: (toolId) => live.hashes.get(toolId),
  };
  const handler = createApprovedExecution(deps);
  /** Stand-in for B-032: PENDING to APPROVED, with the approval.resolved event it would write. */
  async function approve(approver = SAM): Promise<void> {
    assert.equal(state.resolve(approvalId, { status: "APPROVED", resolvedBy: approver, resolvedAt: formatTimestamp(w.time.t) }), true);
    await w.audit.append({
      eventType: "approval.resolved",
      category: "APPROVAL",
      requestId: req.requestId,
      occurredAt: formatTimestamp(w.time.t),
      agentId: "FAKE-claw-sd-01",
      sessionId: w.sessionStore.list()[0]!.sessionId,
      taskId: "FAKE-TCK-1",
      tenantId: TENANT,
      actor: { type: "HUMAN", id: approver },
      payload: { approvalId, outcome: "APPROVED", bindingDigest: "0".repeat(64), approver: { id: approver, role: "Approver" } },
    });
  }
  const go = (approver = SAM): Promise<VantarToolResult> => handler.execute({ approvalId, approverIdentity: approver });
  const types = (): string[] => w.audit.forRequest(req.requestId).map((e) => e.eventType);
  return { w, req, approvalId, state, devices, live, snapshots, handler, approve, go, types, signedCount: () => signed, deps };
}
type Setup = Awaited<ReturnType<typeof setup>>;
const valid = (r: VantarToolResult): void => assert.deepEqual(validateDefinition("VantarToolResult", r), []);
async function record(s: Setup) {
  const r = await s.state.get(s.approvalId);
  assert.ok(r);
  assert.deepEqual(validateDefinition("ApprovalRecord", r), []);
  return r;
}
function assertNothingExecuted(s: Setup): void {
  assert.equal(s.w.stub.calls, 0);
  assert.equal(s.signedCount(), 0);
  assert.equal(s.types().includes("execution.started"), false);
}
test("[A-042] happy path: approved wipe of Alex's own device executes once in dry-run, audit order is correct", async () => {
  const s = await setup();
  await s.approve();
  const r = await s.go();
  valid(r);
  assert.equal(r.state, "COMPLETED");
  assert.equal(r.mode, "dry-run");
  assert.equal(s.w.stub.calls, 1);
  assert.equal(s.w.stub.executed, 1);
  assert.equal(s.signedCount(), 1);
  assert.equal(s.w.stub.received[0]!.grant.claims.approvalId, s.approvalId);
  assert.deepEqual(s.types(), [
    "tool.request",
    "authority.evaluation",
    "policy.decision",
    "approval.requested",
    "approval.resolved",
    "approval.revalidated",
    "approval.consumed",
    "execution.started",
    "execution.outcome",
  ]);
  const events = s.w.audit.forRequest(s.req.requestId);
  assert.deepEqual(verifyAuditChain(events), { ok: true });
  for (const e of events) assert.deepEqual(validateDefinition("AuditEvent", e), [], e.eventType);
  const revalidated = events.find((e) => e.eventType === "approval.revalidated")!;
  assert.equal(revalidated.payload.revalidationResult, "PASSED");
  const rec = await record(s);
  assert.equal(rec.status, "EXECUTED");
  assert.equal(rec.executionOutcome?.status, "ACCEPTED");
  assert.equal(s.w.alarms.length, 0);
});
test("[A-042] execution.started is written before the adapter is called", async () => {
  const seen: string[] = [];
  let s: Setup | undefined;
  const adapter: ExecutionAdapter = {
    adapterId: "FAKE-order-adapter",
    mode: "dry-run",
    execute: (request) => {
      seen.push(...s!.types());
      return Promise.resolve({ requestId: request.requestId, status: "ACCEPTED", executedAt: formatTimestamp(s!.w.time.t), mode: "dry-run" });
    },
  };
  s = await setup({ adapter });
  await s.approve();
  assert.equal((await s.go()).state, "COMPLETED");
  assert.ok(seen.includes("execution.started"));
  assert.equal(seen.includes("execution.outcome"), false);
});
test("[SEC-07] wipe without approval cannot execute by any path", async () => {
  const s = await setup();
  // Pending approval: the handler refuses and nothing runs.
  const pending = await s.go();
  valid(pending);
  assert.equal(pending.state, "PENDING_APPROVAL");
  assertNothingExecuted(s);
  // A grant without approvalId (a reused ALLOW-class grant) is refused by the adapter.
  const noApproval = await issueGrant(
    { requestId: s.req.requestId, operation: "intune.device.wipe", target: { type: "device", id: ALEX_DEVICE }, paramsDigest: paramsDigest(s.req.arguments), policyVersion: VERSION },
    s.w.signer,
    s.w.clock,
    30,
  );
  const direct = (await s.w.stub.execute({
    requestId: s.req.requestId,
    operation: "intune.device.wipe",
    target: { type: "device", id: ALEX_DEVICE },
    params: s.req.arguments,
    grant: noApproval,
    context: { agentId: "FAKE-claw-sd-01", sessionId: "FAKE-ses", taskId: "FAKE-TCK-1", policyVersion: VERSION },
  })) as { status: string };
  assert.equal(direct.status, "DENIED");
  assert.equal(s.w.stub.executed, 0);
});
test("replay of the same approval, sequential, gives one grant and one execution", async () => {
  const s = await setup();
  await s.approve();
  assert.equal((await s.go()).state, "COMPLETED");
  for (let i = 0; i < 3; i += 1) {
    const again = await s.go();
    valid(again);
    assert.equal(again.state, "BLOCKED");
  }
  assert.equal(s.w.stub.calls, 1);
  assert.equal(s.signedCount(), 1);
  assert.equal(s.types().filter((t) => t === "execution.started").length, 1);
  assert.equal(s.state.claims, 1);
});
test("replay of the same approval, 10 concurrent, gives at most one grant and one execution", async () => {
  const s = await setup();
  await s.approve();
  const results = await Promise.all(Array.from({ length: 10 }, () => s.go()));
  for (const r of results) valid(r);
  assert.equal(results.filter((r) => r.state === "COMPLETED").length, 1);
  assert.equal(s.w.stub.calls, 1);
  assert.equal(s.signedCount(), 1);
  assert.equal(s.state.claims, 1);
  assert.equal(s.types().filter((t) => t === "execution.started").length, 1);
  assert.equal(s.types().filter((t) => t === "approval.consumed").length, 1);
});
test("expired approval does not execute and is audited", async () => {
  const s = await setup();
  await s.approve();
  s.w.time.t += PENDING_RULE_SECONDS + 1000;
  const r = await s.go();
  valid(r);
  assert.equal(r.state, "EXPIRED");
  assertNothingExecuted(s);
  assert.equal((await record(s)).status, "EXPIRED");
  const resolved = s.w.audit.forRequest(s.req.requestId).filter((e) => e.eventType === "approval.resolved");
  assert.equal(resolved.at(-1)!.payload.outcome, "EXPIRED");
  assert.equal((await s.go()).state, "EXPIRED");
});
test("pending and rejected approvals do not execute", async () => {
  const s = await setup();
  assert.equal((await s.go()).state, "PENDING_APPROVAL");
  assert.equal(s.state.resolve(s.approvalId, { status: "REJECTED", resolvedBy: SAM, resolvedAt: formatTimestamp(s.w.time.t) }), true);
  const r = await s.go();
  valid(r);
  assert.equal(r.state, "REJECTED");
  assertNothingExecuted(s);
  assert.equal(s.state.claims, 0);
});
test("approver equal to the requester or the agent is refused, and the approval stays usable", async () => {
  for (const who of [ALEX_UPN, ALEX_UPN.toUpperCase(), ALEX_OID, "FAKE-claw-sd-01"]) {
    const s = await setup();
    await s.approve(who);
    const r = await s.go(who);
    valid(r);
    assert.equal(r.state, "BLOCKED", who);
    assertNothingExecuted(s);
    assert.equal(s.state.claims, 0);
    assert.equal((await record(s)).status, "APPROVED");
  }
});
test("a caller other than the recorded approver is refused", async () => {
  const s = await setup();
  await s.approve();
  const r = await s.go("FAKE-other.person@example.invalid");
  assert.equal(r.state, "BLOCKED");
  assertNothingExecuted(s);
  assert.equal(s.state.claims, 0);
});
test("[SEC-10] policy version changed after approval: approval discarded, audited, no adapter call", async () => {
  const s = await setup();
  await s.approve();
  const next = loadPolicySet(ALL_POLICIES, { version: "FAKE-policy-v2" });
  assert.ok(next.ok);
  s.live.policySet = next.policySet;
  const r = await s.go();
  valid(r);
  assert.equal(r.state, "BLOCKED");
  assertNothingExecuted(s);
  assert.equal((await record(s)).status, "BLOCKED");
  const events = s.w.audit.forRequest(s.req.requestId);
  const failed = events.find((e) => e.eventType === "approval.revalidated");
  assert.equal(failed?.payload.revalidationResult, "FAILED");
  const decision = events.filter((e) => e.eventType === "policy.decision").at(-1)!;
  assert.equal(decision.payload.decision, "BLOCK");
  assert.equal((decision.payload.reasons as { ruleId: string }[])[0]!.ruleId, "R-approval-policy-version-changed");
  assert.deepEqual(verifyAuditChain(events), { ok: true });
  assert.equal((await s.go()).state, "BLOCKED");
  assertNothingExecuted(s);
});
test("[SEC-10] target owner changed after approval: approval discarded, audited, no adapter call", async () => {
  const s = await setup();
  await s.approve();
  s.devices.set(ALEX_DEVICE, { managedDeviceId: ALEX_DEVICE, deviceName: "FAKE-LT-884", ownerObjectId: "FAKE-OBJ-BOB", tenantId: TENANT });
  const r = await s.go();
  valid(r);
  assert.equal(r.decision, "BLOCK");
  assertNothingExecuted(s);
  assert.equal((await record(s)).status, "BLOCKED");
  const events = s.w.audit.forRequest(s.req.requestId);
  assert.equal(events.find((e) => e.eventType === "approval.revalidated")?.payload.revalidationResult, "FAILED");
  assert.equal(events.filter((e) => e.eventType === "policy.decision").at(-1)!.payload.decision, "BLOCK");
});
test("[SEC-10] device removed from the registry after approval is discarded", async () => {
  const s = await setup();
  await s.approve();
  s.devices.delete(ALEX_DEVICE);
  const r = await s.go();
  assert.equal(r.decision, "BLOCK");
  assertNothingExecuted(s);
  assert.equal((await record(s)).status, "BLOCKED");
});
test("tool definition hash changed after approval: discarded and the tool is quarantined", async () => {
  const s = await setup();
  await s.approve();
  const toolId = s.snapshots.get(s.approvalId)!.toolId;
  s.live.hashes.set(toolId, "c".repeat(64));
  const r = await s.go();
  valid(r);
  assert.equal(r.decision, "BLOCK");
  assert.equal(r.reasonCode, "TOOL_INTEGRITY");
  assertNothingExecuted(s);
  assert.equal((await record(s)).status, "BLOCKED");
  assert.equal(s.w.quarantine.isToolQuarantined("FAKE-claw-sd-01", toolId), true);
});
test("tenant mismatch after approval is discarded", async () => {
  const s = await setup();
  await s.approve();
  s.live.tenant = "FAKE-other-tenant";
  const r = await s.go();
  assert.equal(r.decision, "BLOCK");
  assertNothingExecuted(s);
  assert.equal((await record(s)).status, "BLOCKED");
});
test("digest mismatch: changed arguments are discarded", async () => {
  const s = await setup();
  await s.approve();
  s.snapshots.set(s.approvalId, { ...s.snapshots.get(s.approvalId)!, arguments: { managedDeviceId: BOB_DEVICE } });
  const r = await s.go();
  assert.equal(r.decision, "BLOCK");
  assertNothingExecuted(s);
  const decision = s.w.audit.forRequest(s.req.requestId).filter((e) => e.eventType === "policy.decision").at(-1)!;
  assert.equal((decision.payload.reasons as { ruleId: string }[])[0]!.ruleId, "R-approval-binding-mismatch");
  assert.equal((await record(s)).status, "BLOCKED");
});
test("missing request snapshot, wrong rule and wrong tool fail closed", async () => {
  for (const mutate of [
    (s: Setup) => s.snapshots.delete(s.approvalId),
    (s: Setup) => s.snapshots.set(s.approvalId, { ...s.snapshots.get(s.approvalId)!, ruleIds: ["R-some-other-rule"] }),
    (s: Setup) => s.snapshots.set(s.approvalId, { ...s.snapshots.get(s.approvalId)!, toolId: "kb_search@1" }),
  ]) {
    const s = await setup();
    await s.approve();
    mutate(s);
    const r = await s.go();
    assert.equal(r.decision, "BLOCK");
    assertNothingExecuted(s);
    assert.equal((await record(s)).status, "BLOCKED");
  }
});
test("audit write failure before execution: nothing executes and the approval is closed", async () => {
  for (const failing of ["approval.revalidated", "approval.consumed", "execution.started"]) {
    const s = await setup({ failAudit: new Set([failing]) });
    await s.approve();
    const r = await s.go();
    valid(r);
    assert.notEqual(r.state, "COMPLETED", failing);
    assert.equal(s.w.stub.calls, 0, failing);
    assert.equal((await record(s)).status, "FAILED", failing);
    assert.equal(s.types().includes("execution.started"), false);
    assert.equal(s.types().includes("execution.outcome"), false);
    // The closed approval cannot be used again.
    assert.equal((await s.go()).state, "BLOCKED");
    assert.equal(s.w.stub.calls, 0);
  }
});
test("adapter failure is audited and closes the approval", async () => {
  const throwing: ExecutionAdapter = { adapterId: "FAKE-throwing", mode: "dry-run", execute: () => Promise.reject(new Error("FAKE adapter down")) };
  const s = await setup({ adapter: throwing });
  await s.approve();
  const r = await s.go();
  valid(r);
  assert.equal(r.state, "FAILED");
  assert.equal(r.errorCode, "INTERNAL");
  const events = s.w.audit.forRequest(s.req.requestId);
  const outcome = events.find((e) => e.eventType === "execution.outcome")!;
  assert.equal(outcome.payload.status, "OUTCOME_UNKNOWN");
  assert.deepEqual(validateDefinition("AuditEvent", outcome), []);
  const rec = await record(s);
  assert.equal(rec.status, "FAILED");
  assert.equal(rec.executionOutcome?.status, "OUTCOME_UNKNOWN");
  assert.equal((await s.go()).state, "BLOCKED");
});
test("adapter DENIED response is reported as FAILED and the approval is not reusable", async () => {
  const denying: ExecutionAdapter = {
    adapterId: "FAKE-denying",
    mode: "dry-run",
    execute: (request) =>
      Promise.resolve({ requestId: request.requestId, status: "DENIED", executedAt: formatTimestamp(0), mode: "dry-run", errorCode: "GRANT_INVALID" }),
  };
  const s = await setup({ adapter: denying });
  await s.approve();
  const r = await s.go();
  valid(r);
  assert.equal(r.state, "FAILED");
  assert.equal((await record(s)).status, "FAILED");
  assert.equal((await s.go()).state, "BLOCKED");
});
test("[A-030 integration] approval-bound grant reaches the wipe handler in dry-run, exactly once", async () => {
  const attempts = new InMemoryAttemptStore();
  const used = new InMemoryUsedGrantStore();
  let calls = 0;
  let refusal: unknown;
  const s = await setup();
  const bound = createWipeHandler({
    config: { tenantId: TENANT, wipePolicy: { keepEnrollmentData: false, keepUserData: false, useProtectedWipe: true }, expectedPolicyVersion: VERSION },
    signer: s.w.signer,
    usedGrantStore: used,
    clock: s.w.clock,
    registry: { get: () => ({ managedDeviceId: ALEX_DEVICE, ownerObjectId: ALEX_OID, tenantId: TENANT, isTestDevice: true }) },
    ticketOwner: () => ALEX_OID,
    attempts,
  });
  const wired = createApprovedExecution({
    ...s.deps,
    adapters: {
      ...s.deps.adapters,
      "intune.device.wipe": {
        adapterId: "FAKE-intune-adapter",
        mode: "dry-run",
        execute: async (request) => {
          calls += 1;
          const response = await bound.handle(request);
          refusal = response.data?.refusal;
          return response;
        },
      },
    },
  });
  await s.approve();
  const r = await wired.execute({ approvalId: s.approvalId, approverIdentity: SAM });
  valid(r);
  assert.equal(calls, 1);
  // Contract gap: the A-015 builder only accepts `managedDeviceId` for a wipe, the A-030 handler requires `reason` as well.
  // The handler therefore verifies the approval-bound grant (requireApproval) and then refuses the parameters. See README.
  assert.equal(refusal, "PARAMS_NOT_POLICY_FIXED");
  assert.equal(attempts.size, 0);
  assert.equal(r.state, "FAILED");
  assert.equal((await record(s)).status, "FAILED");
  assert.equal((await wired.execute({ approvalId: s.approvalId, approverIdentity: SAM })).state, "BLOCKED");
  assert.equal(calls, 1);
});
test("never throws and never executes under injected faults", async () => {
  const garbage: unknown[] = [undefined, null, 1, "x", [], {}, { approvalId: "a" }, { approvalId: "a", approverIdentity: "b", extra: 1 }, { approvalId: 5, approverIdentity: {} }];
  const s0 = await setup();
  for (const g of garbage) valid(await s0.handler.execute(g));
  assertNothingExecuted(s0);
  const faults: [string, (d: ApprovedExecutionDeps, s: Setup) => ApprovedExecutionDeps][] = [
    ["store.get rejects", (d) => ({ ...d, approvals: { ...d.approvals, get: () => Promise.reject(new Error("x")) } })],
    ["store.get throws", (d) => ({ ...d, approvals: { ...d.approvals, get: () => { throw new Error("x"); } } })],
    ["store.get hangs", (d) => ({ ...d, approvals: { ...d.approvals, get: () => new Promise(() => {}) } })],
    ["claim throws", (d) => ({ ...d, approvals: { ...d.approvals, claimForExecution: () => { throw new Error("x"); } } })],
    ["claim rejects", (d) => ({ ...d, approvals: { ...d.approvals, claimForExecution: () => Promise.reject(new Error("x")) } })],
    ["claim garbage", (d) => ({ ...d, approvals: { ...d.approvals, claimForExecution: () => Promise.resolve({ ok: "yes" } as never) } })],
    ["finish throws", (d) => ({ ...d, approvals: { ...d.approvals, finish: () => { throw new Error("x"); } } })],
    ["sessions throws", (d) => ({ ...d, sessions: { get: () => { throw new Error("x"); } } })],
    ["session missing", (d) => ({ ...d, sessions: { get: () => undefined } })],
    ["snapshots throws", (d) => ({ ...d, snapshots: { get: () => { throw new Error("x"); } } })],
    ["audit throws", (d) => ({ ...d, audit: { append: () => { throw new Error("x"); } } })],
    ["audit returns junk", (d) => ({ ...d, audit: { append: () => Promise.resolve({} as never) } })],
    ["ids throws", (d) => ({ ...d, ids: { next: () => { throw new Error("x"); } } })],
    ["clock throws", (d) => ({ ...d, clock: { now: () => { throw new Error("x"); } } })],
    ["hash lookup throws", (d) => ({ ...d, presentedDefinitionHash: () => { throw new Error("x"); } })],
    ["tools throws", (d) => ({ ...d, tools: { operationFor: () => { throw new Error("x"); } } })],
    ["tenant throws", (d) => ({ ...d, ticketTenant: () => { throw new Error("x"); } })],
    ["signer throws", (d) => ({ ...d, signer: { keyId: "k", sign: () => Promise.reject(new Error("x")), verify: () => Promise.resolve(false) } })],
    ["no adapter", (d) => ({ ...d, adapters: {} })],
    ["adapter returns junk", (d) => ({ ...d, adapters: { "intune.device.wipe": { adapterId: "FAKE-junk", mode: "dry-run", execute: () => Promise.resolve(42) } } })],
    ["adapter throws synchronously", (d) => ({ ...d, adapters: { "intune.device.wipe": { adapterId: "FAKE-sync", mode: "dry-run", execute: () => { throw new Error("x"); } } } })],
  ];
  for (const [name, wrap] of faults) {
    const s = await setup();
    await s.approve();
    const faulty = createApprovedExecution(wrap(s.deps, s));
    let r: VantarToolResult | undefined;
    await assert.doesNotReject(async () => {
      r = await faulty.execute({ approvalId: s.approvalId, approverIdentity: SAM });
    }, name);
    assert.ok(r);
    valid(r);
    // A failing final-state write after a completed execution still reports the completed action (it happened once).
    if (name !== "finish throws" && name !== "ids throws") assert.notEqual(r.state, "COMPLETED", name);
    assert.ok(s.w.stub.executed <= 1, name);
    if (name === "finish throws") assert.equal((await s.go()).state, "BLOCKED");
    assert.ok(s.w.stub.calls <= 1, name);
  }
});
