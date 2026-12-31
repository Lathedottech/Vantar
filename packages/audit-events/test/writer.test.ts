import assert from "node:assert/strict";
import { test } from "node:test";
import { AuditWriteError, createAuditReader, createAuditWriter, createInMemoryAuditTable, verifyChain } from "../src/index.ts";
import type { AuditEvent, AuditEventDraft, AuditTablePort } from "../src/index.ts";

// B-013: the durable writer. Sequence and hash chain per request, conditional puts, idempotent retries,
// one session per chain, fail closed on every error, and no secrets in payloads (SEC-16).

function ids() {
  let n = 0;
  return { next: (prefix: string) => `${prefix}-FAKE-${String(++n).padStart(4, "0")}` };
}

function draft(over: Partial<AuditEventDraft> = {}): AuditEventDraft {
  return {
    eventType: "tool.request",
    category: "TOOL_REQUEST",
    requestId: "FAKE-req-1",
    occurredAt: "2026-12-15T12:00:00Z",
    agentId: "FAKE-claw-sd-01",
    sessionId: "FAKE-ses-1",
    taskId: "FAKE-TCK-1",
    tenantId: "FAKE-tenant-acme",
    actor: { type: "AGENT", id: "FAKE-claw-sd-01" },
    policyVersion: "FAKE-policy-1",
    payload: { operation: "entra.user.get", argsDigest: "a".repeat(64) },
    ...over,
  };
}

const decision = (d: string, over: Partial<AuditEventDraft> = {}) =>
  draft({ eventType: "policy.decision", category: "POLICY_DECISION", actor: { type: "SYSTEM", id: "FAKE-gw" }, payload: { decision: d }, ...over });

async function rejectsWith(p: Promise<unknown>, code: AuditWriteError["code"]): Promise<void> {
  await assert.rejects(p, (err: unknown) => err instanceof AuditWriteError && err.code === code);
}

test("[B-013] events of one request get sequence 0, 1, 2 and a verifiable chain", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  const a = await writer.append(draft());
  const b = await writer.append(draft({ eventType: "authority.evaluation", category: "AUTHORITY_EVALUATION", payload: {} }));
  const c = await writer.append(decision("BLOCK"));
  assert.deepEqual([a.sequence, b.sequence, c.sequence], [0, 1, 2]);
  assert.equal(a.prevEventHash, null);
  assert.equal(b.prevEventHash, a.eventHash);
  const trail = await createAuditReader(table).byRequest("FAKE-req-1");
  assert.ok(trail.ok);
  assert.deepEqual(trail.value.chain, { ok: true, events: 3, state: "CLOSED", decision: "BLOCK" });
});

test("[B-013] chains of different requests are independent", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  await writer.append(draft());
  const other = await writer.append(draft({ requestId: "FAKE-req-2" }));
  assert.equal(other.sequence, 0);
  assert.equal(other.prevEventHash, null);
});

test("[B-013] concurrent writers on one request never share a sequence number", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids(), maxAttempts: 10 });
  await writer.append(draft());
  await writer.append(decision("REQUIRE_APPROVAL"));
  await writer.append(draft({ eventType: "approval.requested", category: "APPROVAL", payload: { outcome: "REQUESTED" } }));
  const resolved = (n: number) => draft({ eventType: "approval.revalidated", category: "APPROVAL", payload: { n } });
  const written = await Promise.all([1, 2, 3, 4].map((n) => writer.append(resolved(n))));
  assert.deepEqual(written.map((e) => e.sequence).sort(), [3, 4, 5, 6]);
  const events = table.all().filter((e) => e.requestId === "FAKE-req-1").sort((x, y) => x.sequence - y.sequence);
  assert.equal(events.length, 7);
  assert.equal(verifyChain(events).ok, true);
});

test("[B-013] a writer that keeps losing the race gives up with CHAIN_CONFLICT", async () => {
  const table = createInMemoryAuditTable();
  const losing: AuditTablePort = { ...table, putIfAbsent: () => Promise.resolve("EXISTS") };
  await rejectsWith(createAuditWriter({ table: losing, ids: ids(), maxAttempts: 3 }).append(draft()), "CHAIN_CONFLICT");
  assert.equal(table.all().length, 0);
});

test("[B-013] a retry with the same eventId returns the stored event and writes nothing twice", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  await writer.append(draft());
  const first = await writer.append(decision("ALLOW"));
  const outcome = draft({ eventId: "evo-FAKE-1", eventType: "execution.outcome", category: "EXECUTION_OUTCOME", payload: { status: "OK" } });
  const once = await writer.append(outcome);
  const twice = await writer.append(outcome);
  assert.deepEqual(twice, once);
  assert.equal(table.all().length, 3);
  assert.equal(first.sequence, 1);
});

test("[B-013] an eventId reused for a different event is refused", async () => {
  const writer = createAuditWriter({ table: createInMemoryAuditTable(), ids: ids() });
  await writer.append(draft({ eventId: "evt-FAKE-x" }));
  await rejectsWith(writer.append(decision("ALLOW", { eventId: "evt-FAKE-x" })), "CHAIN_CONFLICT");
});

test("[B-013] another session cannot extend a request's chain", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  await writer.append(draft());
  await rejectsWith(writer.append(decision("ALLOW", { sessionId: "FAKE-ses-intruder" })), "CHAIN_CONFLICT");
  assert.equal(table.all().length, 1);
});

test("[B-013] a chain with a gap is not extended", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  await writer.append(draft());
  await writer.append(draft({ eventType: "authority.evaluation", category: "AUTHORITY_EVALUATION", payload: {} }));
  table.tamper.remove("FAKE-req-1", 0);
  let puts = 0;
  const counting: AuditTablePort = { ...table, putIfAbsent: (...a) => ((puts += 1), table.putIfAbsent(...a)) };
  await rejectsWith(createAuditWriter({ table: counting, ids: ids(), maxAttempts: 50 }).append(decision("ALLOW")), "CHAIN_CONFLICT");
  assert.equal(puts, 0, "refused at once, no write attempt");
});

test("[B-013] storage failures and an aborted signal reject without writing", async () => {
  const table = createInMemoryAuditTable();
  const readFails: AuditTablePort = { ...table, listByRequest: () => Promise.reject(new Error("FAKE throttled")) };
  const writeFails: AuditTablePort = { ...table, putIfAbsent: () => Promise.reject(new Error("FAKE timeout")) };
  await rejectsWith(createAuditWriter({ table: readFails, ids: ids() }).append(draft()), "STORAGE");
  await rejectsWith(createAuditWriter({ table: writeFails, ids: ids() }).append(draft()), "STORAGE");
  const aborted = new AbortController();
  aborted.abort();
  await rejectsWith(createAuditWriter({ table, ids: ids() }).append(draft(), aborted.signal), "ABORTED");
  assert.equal(table.all().length, 0);
});

test("[B-013] malformed drafts are refused before any read or write", async () => {
  let touched = 0;
  const table = createInMemoryAuditTable();
  const counting: AuditTablePort = {
    ...table,
    listByRequest: (...a) => ((touched += 1), table.listByRequest(...a)),
    putIfAbsent: (...a) => ((touched += 1), table.putIfAbsent(...a)),
  };
  const writer = createAuditWriter({ table: counting, ids: ids() });
  const bad: Partial<AuditEventDraft>[] = [
    { category: "EXECUTION" },
    { requestId: "has space" },
    { tenantId: "" },
    { actor: { type: "ROBOT" as "AGENT", id: "FAKE-x" } },
    { occurredAt: "yesterday" },
    { payload: [] as unknown as Record<string, unknown> },
    { payload: { n: 1.5 } },
    { payload: { big: "x".repeat(20_000) } },
    { eventId: "bad id" },
  ];
  for (const over of bad) await rejectsWith(writer.append(draft(over)), "INVALID_DRAFT");
  assert.equal(touched, 0);
});

test("[SEC-16] payloads with secrets, tokens or credentials are refused", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  const bad: Record<string, unknown>[] = [
    { sessionToken: "FAKE" },
    { nested: { access_token: "FAKE" } },
    { list: [{ clientSecret: "FAKE" }] },
    { Authorization: "FAKE" },
    { password: "FAKE" },
    { header: "Bearer FAKEFAKEFAKEFAKE" },
    // A JWT-shaped FAKE value, built at run time so the secret scanner does not flag the test itself.
    { value: [Buffer.from('{"alg":"none"}').toString("base64url"), Buffer.from('{"sub":"FAKE"}').toString("base64url"), "FAKE"].join(".") },
    { privateKey: "FAKE" },
  ];
  for (const payload of bad) await rejectsWith(writer.append(draft({ payload })), "FORBIDDEN_CONTENT");
  assert.equal(table.all().length, 0);
  // Digests and ids are allowed.
  await writer.append(draft({ payload: { argsDigest: "b".repeat(64), grantId: "FAKE-grt-1", presentedDefinitionHash: "c".repeat(64) } }));
});

test("[B-013] the writer never hands out its own copy of a stored event", async () => {
  const table = createInMemoryAuditTable();
  const writer = createAuditWriter({ table, ids: ids() });
  const written = await writer.append(draft());
  (written.payload as Record<string, unknown>)["operation"] = "changed";
  const stored = table.all()[0] as AuditEvent;
  assert.equal(stored.payload["operation"], "entra.user.get");
});
