import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SESSION_EVENTS, auditGapLine, createAlarmHook, createAuditReader, createAuditWriter, createInMemoryAuditTable } from "../src/index.ts";
import type { AuditEventDraft, AuditTablePort } from "../src/index.ts";

// B-013: the read-only reader (by request, by session and time) and the AUDIT_GAP metric line.

function ids() {
  let n = 0;
  return { next: (prefix: string) => `${prefix}-FAKE-${++n}` };
}

const base: AuditEventDraft = {
  eventType: "policy.decision",
  category: "POLICY_DECISION",
  requestId: "FAKE-req-1",
  occurredAt: "2026-12-15T12:00:00Z",
  agentId: "FAKE-claw",
  sessionId: "FAKE-ses-1",
  taskId: "FAKE-TCK-1",
  tenantId: "FAKE-tenant",
  actor: { type: "SYSTEM", id: "FAKE-gw" },
  payload: { decision: "BLOCK" },
};

async function seeded() {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  for (const [requestId, occurredAt] of [
    ["FAKE-req-1", "2026-12-15T12:00:00Z"],
    ["FAKE-req-2", "2026-12-15T12:05:00Z"],
    ["FAKE-req-3", "2026-12-15T12:10:00Z"],
  ] as const) {
    await writer.append({ ...base, requestId, occurredAt });
  }
  await writer.append({ ...base, requestId: "FAKE-req-9", sessionId: "FAKE-ses-other" });
  return { table, reader: createAuditReader(table) };
}

test("[B-013] reads one request with its chain report", async () => {
  const { reader } = await seeded();
  const r = await reader.byRequest("FAKE-req-2");
  assert.ok(r.ok);
  assert.equal(r.value.events.length, 1);
  assert.deepEqual(r.value.chain, { ok: true, events: 1, state: "CLOSED", decision: "BLOCK" });
  const missing = await reader.byRequest("FAKE-req-404");
  assert.ok(missing.ok && !missing.value.chain.ok);
});

test("[B-013] reads one session, optionally within a time range and a limit", async () => {
  const { reader } = await seeded();
  const all = await reader.bySession("FAKE-ses-1");
  assert.ok(all.ok);
  assert.deepEqual(all.value.map((e) => e.requestId), ["FAKE-req-1", "FAKE-req-2", "FAKE-req-3"]);
  const window = await reader.bySession("FAKE-ses-1", { from: "2026-12-15T12:01:00Z", to: "2026-12-15T12:09:00Z" });
  assert.ok(window.ok);
  assert.deepEqual(window.value.map((e) => e.requestId), ["FAKE-req-2"]);
  const limited = await reader.bySession("FAKE-ses-1", { limit: 2 });
  assert.ok(limited.ok && limited.value.length === 2);
});

test("[B-013] invalid queries are refused before storage is touched", async () => {
  let touched = 0;
  const table = createInMemoryAuditTable();
  const counting: AuditTablePort = {
    ...table,
    listByRequest: (...a) => ((touched += 1), table.listByRequest(...a)),
    listBySession: (...a) => ((touched += 1), table.listBySession(...a)),
  };
  const reader = createAuditReader(counting);
  for (const id of [undefined, "", "a b", 42, "x".repeat(200)]) {
    assert.deepEqual(await reader.byRequest(id), { ok: false, reason: "INVALID_QUERY" });
    assert.deepEqual(await reader.bySession(id), { ok: false, reason: "INVALID_QUERY" });
  }
  for (const range of [{ from: "noon" }, { to: 5 }, { from: "2026-12-15T13:00:00Z", to: "2026-12-15T12:00:00Z" }, { limit: 0 }, { limit: MAX_SESSION_EVENTS + 1 }, { limit: 1.5 }]) {
    assert.deepEqual(await reader.bySession("FAKE-ses-1", range), { ok: false, reason: "INVALID_QUERY" });
  }
  assert.equal(touched, 0);
});

test("[B-013] a storage failure is reported, not thrown", async () => {
  const table = createInMemoryAuditTable();
  const failing: AuditTablePort = {
    ...table,
    listByRequest: () => Promise.reject(new Error("FAKE")),
    listBySession: () => Promise.reject(new Error("FAKE")),
  };
  const reader = createAuditReader(failing);
  assert.deepEqual(await reader.byRequest("FAKE-req-1"), { ok: false, reason: "STORAGE" });
  assert.deepEqual(await reader.bySession("FAKE-ses-1"), { ok: false, reason: "STORAGE" });
});

test("[B-013] the reader has no write method", () => {
  const reader = createAuditReader(createInMemoryAuditTable());
  assert.deepEqual(Object.keys(reader).sort(), ["byRequest", "bySession"]);
});

test("[B-013] AUDIT_GAP becomes one CloudWatch metric line with the request id only", () => {
  const line = JSON.parse(auditGapLine("FAKE-req-1", 1_700_000_000_000)) as Record<string, unknown>;
  assert.equal(line["AuditGap"], 1);
  assert.equal(line["Alarm"], "AUDIT_GAP");
  assert.equal(line["requestId"], "FAKE-req-1");
  assert.deepEqual(Object.keys(line).sort(), ["Alarm", "AuditGap", "_aws", "requestId"]);
  const aws = line["_aws"] as { CloudWatchMetrics: { Namespace: string; Metrics: { Name: string }[] }[] };
  assert.equal(aws.CloudWatchMetrics[0]?.Namespace, "Vantar");
  assert.equal(aws.CloudWatchMetrics[0]?.Metrics[0]?.Name, "AuditGap");
  assert.equal((JSON.parse(auditGapLine("not an id <script>", 0)) as Record<string, unknown>)["requestId"], "invalid");
});

test("[B-013] the alarm hook writes the line and never throws", () => {
  const lines: string[] = [];
  createAlarmHook({ write: (l) => lines.push(l), clock: { now: () => 1 } })("AUDIT_GAP", "FAKE-req-1");
  assert.equal(lines.length, 1);
  const throwing = createAlarmHook({ write: () => { throw new Error("FAKE log down"); }, clock: { now: () => 1 } });
  assert.doesNotThrow(() => throwing("AUDIT_GAP", "FAKE-req-1"));
});
