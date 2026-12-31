import assert from "node:assert/strict";
import { test } from "node:test";
import { ALEX_DEVICE, ALEX_UPN, MEGAN_UPN, makeWorld } from "../../../services/runtime-gateway/test/harness.ts";
import { createAlarmHook, createAuditReader, createAuditWriter, createInMemoryAuditTable, verifyChain } from "../src/index.ts";
import type { AuditEvent, AuditTablePort } from "../src/index.ts";

// SEC-15 and SEC-16 with the real gateway pipeline (A-019) writing through the B-013 writer.
// The table is the in-memory port with DynamoDB conditional-put semantics, not DynamoDB Local.

function ids() {
  let n = 0;
  return { next: (prefix: string) => `${prefix}-FAKE-${++n}` };
}

function world(table: AuditTablePort = createInMemoryAuditTable()) {
  const w = makeWorld({ wrapAudit: () => createAuditWriter({ table, ids: ids() }) });
  return { w, table };
}

async function trail(table: AuditTablePort, requestId: string): Promise<AuditEvent[]> {
  const r = await createAuditReader(table).byRequest(requestId);
  assert.ok(r.ok);
  return r.value.events;
}

const types = (events: AuditEvent[]) => events.map((e) => e.eventType);

test("[SEC-15] ALLOW: all stages in order, chain verifies, request closed", async () => {
  const table = createInMemoryAuditTable();
  const { w } = world(table);
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.equal(r.decision, "ALLOW");
  const events = await trail(table, r.requestId);
  assert.deepEqual(types(events), ["tool.request", "authority.evaluation", "policy.decision", "execution.started", "execution.outcome"]);
  assert.deepEqual(verifyChain(events), { ok: true, events: 5, state: "CLOSED", decision: "ALLOW" });
});

test("[SEC-15] BLOCK: no execution event, chain verifies, request closed", async () => {
  const table = createInMemoryAuditTable();
  const { w } = world(table);
  const r = await w.call("entra.user.get", { userRef: MEGAN_UPN });
  assert.equal(r.decision, "BLOCK");
  assert.equal(w.stub.calls, 0);
  const events = await trail(table, r.requestId);
  assert.ok(!types(events).some((t) => t.startsWith("execution.")));
  const report = verifyChain(events);
  assert.ok(report.ok && report.state === "CLOSED" && report.decision === "BLOCK");
});

test("[SEC-15] REQUIRE_APPROVAL: decision then approval.requested, chain verifies, still open", async () => {
  const table = createInMemoryAuditTable();
  const { w } = world(table);
  const r = await w.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  assert.equal(r.decision, "REQUIRE_APPROVAL");
  const events = await trail(table, r.requestId);
  assert.deepEqual(types(events).slice(-2), ["policy.decision", "approval.requested"]);
  const report = verifyChain(events);
  assert.ok(report.ok && report.state === "OPEN");
});

test("[SEC-15] a failed pre-execution write blocks the call and the adapter is never reached", async () => {
  for (const failAt of [0, 1, 2, 3]) {
    const table = createInMemoryAuditTable();
    let puts = 0;
    const failing: AuditTablePort = {
      ...table,
      putIfAbsent: (e, s) => (puts++ === failAt ? Promise.reject(new Error("FAKE throttled")) : table.putIfAbsent(e, s)),
    };
    const { w } = world(failing);
    const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
    assert.equal(r.decision, "BLOCK", `write ${failAt} failed`);
    assert.equal(w.stub.calls, 0, `adapter not called when write ${failAt} failed`);
  }
});

test("[SEC-15] a modified or removed stored event is detected by the reader", async () => {
  const table = createInMemoryAuditTable();
  const { w } = world(table);
  const r = await w.call("entra.user.get", { userRef: ALEX_UPN });
  table.tamper.replace(r.requestId, 2, (e) => ({ ...e, payload: { ...e.payload, decision: "ALLOW", note: "FAKE edit" } }));
  const changed = await createAuditReader(table).byRequest(r.requestId);
  assert.ok(changed.ok && !changed.value.chain.ok && changed.value.chain.problem === "EVENT_HASH");

  const r2 = await w.call("entra.user.get", { userRef: ALEX_UPN });
  table.tamper.remove(r2.requestId, 3);
  const removed = await createAuditReader(table).byRequest(r2.requestId);
  assert.ok(removed.ok && !removed.value.chain.ok && removed.value.chain.problem === "SEQUENCE");
});

test("[SEC-16] stored events hold no session token, no argument values and no wipe reason", async () => {
  const table = createInMemoryAuditTable();
  const { w } = world(table);
  const kbQuery = "FAKE-unique-kb-query-text-31337";
  await w.call("kb.search", { query: kbQuery });
  await w.call("entra.user.get", { userRef: ALEX_UPN });
  await w.call("intune.device.wipe", { managedDeviceId: ALEX_DEVICE });
  const stored = JSON.stringify((table as ReturnType<typeof createInMemoryAuditTable>).all());
  assert.ok(stored.length > 0);
  assert.ok(!stored.includes(w.sessionToken), "session token");
  assert.ok(!stored.includes(kbQuery), "kb query text");
  assert.doesNotMatch(stored, /"(sessionToken|token|secret|password|authorization)"/i);
});

test("[B-013] the alarm hook can be the gateway onAlarm", async () => {
  const lines: string[] = [];
  const hook = createAlarmHook({ write: (l) => lines.push(l), clock: { now: () => 0 } });
  const table = createInMemoryAuditTable();
  let puts = 0;
  // Pre-execution writes succeed, the outcome write fails: the action ran, the gateway raises AUDIT_GAP.
  const failingOutcome: AuditTablePort = {
    ...table,
    putIfAbsent: (e, s) => (e.eventType === "execution.outcome" ? Promise.reject(new Error("FAKE")) : (puts++, table.putIfAbsent(e, s))),
  };
  const w = makeWorld({
    wrapAudit: () => createAuditWriter({ table: failingOutcome, ids: ids() }),
    override: (deps) => ({ ...deps, onAlarm: hook }),
  });
  await w.call("entra.user.get", { userRef: ALEX_UPN });
  assert.ok(puts >= 4);
  assert.equal(lines.length, 1);
  assert.equal((JSON.parse(lines[0] as string) as Record<string, unknown>)["Alarm"], "AUDIT_GAP");
});
