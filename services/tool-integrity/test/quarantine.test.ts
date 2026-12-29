import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  createInMemoryQuarantine, loadPins, recordQuarantine, toolFactsFor, type QuarantineAuditEvent,
} from "../src/index.ts";

const artifact = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "approved-tool-hashes.json"), "utf8"));
const TOOL = artifact.tools[0].toolId as string;
const HASH = artifact.tools[0].definitionHash as string;
const ctx = { sessionId: "FAKE-sess-1", agentId: "FAKE-agent-1", toolId: TOOL };

test("recordQuarantine failure path returns ok:false and does not throw", () => {
  const { store } = createInMemoryQuarantine();
  const broken = { ...store, checkAndRecord: () => { throw new Error("boom"); } };
  assert.deepEqual(recordQuarantine(broken, ctx, { quarantine: ["SESSION"], signals: ["CANARY"] }), { ok: false, reason: "RECORD_ERROR" });
});

test("reason is UNKNOWN without a CANARY signal or a mismatch flag", () => {
  const { store } = createInMemoryQuarantine();
  assert.equal(recordQuarantine(store, ctx, { quarantine: ["TOOL"] }).ok, true);
  assert.equal(store.list()[0]!.reason, "UNKNOWN");
  const b = createInMemoryQuarantine();
  recordQuarantine(b.store, ctx, { quarantine: ["TOOL"], integrityMismatch: true });
  assert.equal(b.store.list()[0]!.reason, "INTEGRITY_MISMATCH");
  const c = createInMemoryQuarantine();
  recordQuarantine(c.store, ctx, { quarantine: ["SESSION"], signals: ["CANARY"] });
  assert.equal(c.store.list()[0]!.reason, "CANARY");
});

test("the request-path store has no release property", () => {
  const { store, admin } = createInMemoryQuarantine();
  assert.equal("release" in store, false);
  assert.equal(typeof admin.release, "function");
});

test("onAudit fires on record and release; release needs actorId and reason", () => {
  const events: QuarantineAuditEvent[] = [];
  const { store, admin } = createInMemoryQuarantine({ onAudit: (e) => { events.push(e); } });
  store.record("TOOL", ctx, "INTEGRITY_MISMATCH");
  assert.equal(events[0]!.type, "QUARANTINE_RECORDED");
  assert.equal(events[0]!.reasonCode, "INTEGRITY_MISMATCH");
  assert.deepEqual(admin.release("TOOL", ctx, "", "why"), { released: false, reason: "INVALID_ACTOR" });
  assert.deepEqual(admin.release("TOOL", ctx, "FAKE-admin", "  "), { released: false, reason: "INVALID_REASON" });
  assert.equal(store.isToolQuarantined(ctx.agentId, TOOL), true);
  assert.deepEqual(admin.release("TOOL", ctx, "FAKE-admin", "FAKE-ticket closed"), { released: true });
  assert.equal(events[1]!.type, "QUARANTINE_RELEASED");
  assert.equal(events[1]!.actorId, "FAKE-admin");
  assert.equal(store.isToolQuarantined(ctx.agentId, TOOL), false);
});

test("failing audit hook: record reports AUDIT_FAILED but stays quarantined; release is refused", () => {
  let fail = false;
  const { store, admin } = createInMemoryQuarantine({ onAudit: () => { if (fail) throw new Error("x"); } });
  fail = true;
  assert.deepEqual(store.record("SESSION", ctx, "CANARY"), { ok: false, reason: "AUDIT_FAILED" });
  assert.equal(store.isSessionQuarantined(ctx.sessionId, ctx.agentId), true);
  assert.deepEqual(admin.release("SESSION", ctx, "FAKE-admin", "r"), { released: false, reason: "AUDIT_FAILED" });
  assert.equal(store.isSessionQuarantined(ctx.sessionId, ctx.agentId), true);
});

test("checkAndRecord is atomic: exactly one parallel caller sees not-quarantined", async () => {
  const { store } = createInMemoryQuarantine();
  const results = await Promise.all(Array.from({ length: 100 }, async () => store.checkAndRecord("SESSION", ctx, "CANARY")));
  assert.equal(results.filter((r) => !r.alreadyQuarantined).length, 1);
  assert.equal(store.list().length, 1);
});

test("after a canary hit, many parallel calls are all blocked", async () => {
  const { store } = createInMemoryQuarantine();
  const decide = (): "BLOCK" | "ALLOW" => {
    const { alreadyQuarantined, result } = store.checkAndRecord("SESSION", ctx, "CANARY");
    return alreadyQuarantined || !result.ok ? "BLOCK" : "ALLOW";
  };
  // the canary call itself records; every later call is blocked
  assert.equal(recordQuarantine(store, ctx, { quarantine: ["SESSION"], signals: ["CANARY"] }).ok, true);
  const out = await Promise.all(Array.from({ length: 200 }, async () => decide()));
  assert.equal(out.every((d) => d === "BLOCK"), true);
});

test("store cap: when full, new entries are not stored and record returns STORE_FULL", () => {
  const { store } = createInMemoryQuarantine({ maxEntries: 2 });
  assert.equal(store.record("TOOL", { ...ctx, toolId: "a@1" }, "UNKNOWN").ok, true);
  assert.equal(store.record("TOOL", { ...ctx, toolId: "b@1" }, "UNKNOWN").ok, true);
  assert.deepEqual(store.record("TOOL", { ...ctx, toolId: "c@1" }, "UNKNOWN"), { ok: false, reason: "STORE_FULL" });
  assert.equal(store.list().length, 2);
  assert.equal(store.record("TOOL", { ...ctx, toolId: "a@1" }, "UNKNOWN").ok, true); // existing: no growth
  const r = recordQuarantine(store, { ...ctx, toolId: "c@1" }, { quarantine: ["TOOL"] });
  assert.deepEqual(r, { ok: false, reason: "STORE_FULL" });
});

test("odd or look-alike tool ids fail closed with no approval", () => {
  const { store } = createInMemoryQuarantine();
  const state = { pins: loadPins(artifact), quarantine: store, scope: { sessionId: ctx.sessionId, agentId: ctx.agentId } };
  const cyr = TOOL.replace("t", "\u0442").replace("e", "\u0435"); // Cyrillic look-alikes
  const fullwidth = TOOL.replace("t", "\uFF54");
  for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty", TOOL.toUpperCase(), cyr, fullwidth, TOOL + "\u200b", ` ${TOOL}`]) {
    assert.notEqual(id, TOOL);
    const f = toolFactsFor(id, HASH, state);
    assert.equal(f.isApproved, false, id);
    assert.equal(f.integrityMatch, false, id);
  }
});
