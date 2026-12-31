import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { computeEventHash, verifyChain } from "../src/index.ts";
import type { AuditEvent } from "../src/index.ts";

// B-013, SEC-15: the A-004 hash vectors, and detection of changed, removed and out-of-order events.

const vectors = JSON.parse(
  readFileSync(new URL("../../contracts/fixtures/hash-vectors.json", import.meta.url), "utf8"),
) as { auditChain: { event: Omit<AuditEvent, "eventHash">; canonical: string; eventHash: string }[] };

const vectorChain = (): AuditEvent[] => vectors.auditChain.map((v) => ({ ...structuredClone(v.event), eventHash: v.eventHash }));

/** Re-seals a chain after a change, the way an attacker with write access would. */
function reseal(events: AuditEvent[]): AuditEvent[] {
  let prev: string | null = null;
  return events.map((e, sequence) => {
    const { eventHash: _old, ...rest } = e;
    void _old;
    const unsealed = { ...rest, sequence, prevEventHash: prev };
    const eventHash = computeEventHash(unsealed);
    prev = eventHash;
    return { ...unsealed, eventHash };
  });
}

test("[B-013] the A-004 hash vectors recompute and the vector chain verifies", () => {
  for (const v of vectors.auditChain) assert.equal(computeEventHash(v.event), v.eventHash);
  const report = verifyChain(vectorChain());
  assert.deepEqual(report, { ok: true, events: 3, state: "CLOSED", decision: "BLOCK" });
});

test("[SEC-15] a changed payload, actor or decision is detected", () => {
  for (const change of [
    (e: AuditEvent) => ({ ...e, payload: { ...e.payload, extra: "x" } }),
    (e: AuditEvent) => ({ ...e, actor: { type: "HUMAN" as const, id: "FAKE-someone" } }),
    (e: AuditEvent) => ({ ...e, occurredAt: "2030-01-01T00:00:00Z" }),
  ]) {
    const events = vectorChain();
    events[1] = change(events[1] as AuditEvent);
    assert.deepEqual(verifyChain(events), { ok: false, index: 1, problem: "EVENT_HASH" });
  }
});

test("[SEC-15] a removed event in the middle is detected", () => {
  const events = vectorChain();
  events.splice(1, 1);
  const report = verifyChain(events);
  assert.equal(report.ok, false);
  assert.ok(!report.ok && report.index === 1 && report.problem === "SEQUENCE");
});

test("[SEC-15] one event changed and re-hashed on its own is caught by the next link", () => {
  const events = vectorChain();
  const { eventHash: _h, ...rest } = events[1] as AuditEvent;
  void _h;
  const forged = { ...rest, payload: { ...rest.payload, forged: true } };
  events[1] = { ...forged, eventHash: computeEventHash(forged) };
  assert.deepEqual(verifyChain(events), { ok: false, index: 2, problem: "PREV_HASH" });
});

test("[SEC-15] a removed first event is detected", () => {
  const report = verifyChain(vectorChain().slice(1));
  assert.ok(!report.ok && report.index === 0);
});

test("[SEC-15] a forged decision is detected, unless the whole chain is re-sealed", () => {
  // Turning BLOCK into ALLOW and re-sealing produces a valid-looking chain. This is why the table denies updates
  // and deletes to everyone: the chain proves integrity of what was written, the table policy keeps it written.
  const events = vectorChain();
  const decision = events[2] as AuditEvent;
  events[2] = { ...decision, payload: { ...decision.payload, decision: "ALLOW" } };
  assert.equal(verifyChain(events).ok, false);
  assert.equal(verifyChain(reseal(events)).ok, true);
});

test("[SEC-15] events of another request or session are detected", () => {
  const otherRequest = vectorChain();
  otherRequest[2] = { ...(otherRequest[2] as AuditEvent), requestId: "FAKE-req-other" };
  assert.ok(!verifyChain(reseal(otherRequest)).ok);
  const otherSession = vectorChain();
  otherSession[2] = { ...(otherSession[2] as AuditEvent), sessionId: "FAKE-ses-other" };
  const report = verifyChain(reseal(otherSession));
  assert.ok(!report.ok && report.problem === "SESSION_ID");
});

test("[SEC-15] an order the pipeline never produces is rejected even when correctly sealed", () => {
  const base = vectorChain();
  const decision = base[2] as AuditEvent;
  const started = { ...decision, eventType: "execution.started" as const, category: "EXECUTION" as const, payload: { grantId: "FAKE-grt" } };
  const outcome = { ...decision, eventType: "execution.outcome" as const, category: "EXECUTION_OUTCOME" as const, payload: { status: "OK" } };
  const blocked = { ...decision, payload: { decision: "BLOCK", reasons: [] } };
  const cases: [string, AuditEvent[]][] = [
    ["execution after BLOCK", [...base.slice(0, 2), blocked, started]],
    ["execution with no decision", [...base.slice(0, 2), started]],
    ["outcome without start", [...base.slice(0, 2), { ...decision, payload: { decision: "ALLOW" } }, outcome]],
    ["two decisions", [...base, decision]],
    ["tool.request twice", [base[0] as AuditEvent, base[0] as AuditEvent]],
    ["approval without REQUIRE_APPROVAL", [...base, { ...decision, eventType: "approval.requested", category: "APPROVAL", payload: {} }]],
    ["unknown decision", [...base.slice(0, 2), { ...decision, payload: { decision: "MAYBE" } }]],
    ["category does not match type", [...base.slice(0, 2), { ...decision, category: "EXECUTION" }]],
  ];
  for (const [name, events] of cases) {
    const report = verifyChain(reseal(events));
    assert.ok(!report.ok && (report.problem === "ORDER" || report.problem === "CATEGORY"), name);
  }
});

test("[SEC-15] the expected orders verify, with the right end state", () => {
  const base = vectorChain();
  const decision = base[2] as AuditEvent;
  const ev = (eventType: AuditEvent["eventType"], category: AuditEvent["category"], payload: Record<string, unknown>) => ({
    ...decision,
    eventType,
    category,
    payload,
  });
  const allowRun = [...base.slice(0, 2), ev("policy.decision", "POLICY_DECISION", { decision: "ALLOW" }), ev("execution.started", "EXECUTION", {}), ev("execution.outcome", "EXECUTION_OUTCOME", {})];
  assert.deepEqual(verifyChain(reseal(allowRun)), { ok: true, events: 5, state: "CLOSED", decision: "ALLOW" });
  const blockOnly = [ev("policy.decision", "POLICY_DECISION", { decision: "BLOCK" })];
  assert.deepEqual(verifyChain(reseal(blockOnly)), { ok: true, events: 1, state: "CLOSED", decision: "BLOCK" });
  const approvalPath = [
    ...base.slice(0, 2),
    ev("policy.decision", "POLICY_DECISION", { decision: "REQUIRE_APPROVAL" }),
    ev("approval.requested", "APPROVAL", { outcome: "REQUESTED" }),
    ev("approval.resolved", "APPROVAL", { outcome: "APPROVED" }),
    ev("approval.revalidated", "APPROVAL", { outcome: "REVALIDATED" }),
    ev("approval.consumed", "APPROVAL", { outcome: "CONSUMED" }),
    ev("execution.started", "EXECUTION", {}),
    ev("execution.outcome", "EXECUTION_OUTCOME", {}),
  ];
  assert.deepEqual(verifyChain(reseal(approvalPath)), { ok: true, events: 9, state: "CLOSED", decision: "REQUIRE_APPROVAL" });
  const rejected = [...approvalPath.slice(0, 4), ev("approval.resolved", "APPROVAL", { outcome: "REJECTED" })];
  assert.equal((verifyChain(reseal(rejected)) as { state: string }).state, "CLOSED");
  assert.ok(!verifyChain(reseal([...rejected, ev("approval.consumed", "APPROVAL", {})])).ok, "nothing after a rejection");
});

test("[B-013] an empty chain and malformed events are reported, never thrown", () => {
  assert.deepEqual(verifyChain([]), { ok: false, index: 0, problem: "EMPTY" });
  const bad = vectorChain();
  (bad[0] as unknown as Record<string, unknown>)["payload"] = { n: 1.5 };
  assert.deepEqual(verifyChain(bad), { ok: false, index: 0, problem: "EVENT_HASH" });
});
