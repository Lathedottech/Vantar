import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { failClosedToolFacts } from "../../authority-engine/src/registries.ts";
import {
  CANARY_TOOLS,
  FAIL_CLOSED_FACTS,
  createInMemoryQuarantine,
  loadPins,
  recordQuarantine,
  toolFactsFor,
  type ToolIntegrityState,
} from "../src/index.ts";

const artifact = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "approved-tool-hashes.json"), "utf8"));
const TOOL = artifact.tools[0].toolId as string;
const HASH = artifact.tools[0].definitionHash as string;
const SCOPE = { sessionId: "FAKE-sess-1", agentId: "FAKE-agent-1" };

function state() {
  const q = createInMemoryQuarantine();
  const s: ToolIntegrityState = { pins: loadPins(artifact), quarantine: q.store, scope: SCOPE };
  return { s, ...q };
}

test("fail-closed facts match the authority engine's", () => {
  assert.deepEqual(FAIL_CLOSED_FACTS, failClosedToolFacts("x", undefined));
});
test("approved tool with matching hash carries both hashes", () => {
  const f = toolFactsFor(TOOL, HASH, state().s);
  assert.deepEqual(f, { isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false, approvedHash: HASH, presentedHash: HASH });
});
test("changed definition: mismatch, both hashes differ in the facts", () => {
  const other = "f".repeat(64);
  const f = toolFactsFor(TOOL, other, state().s);
  assert.equal(f.isApproved, true);
  assert.equal(f.integrityMatch, false);
  assert.equal(f.approvedHash, HASH);
  assert.equal(f.presentedHash, other);
});
test("unknown tool, missing or malformed hash, bad input give no integrity match", () => {
  const { s } = state();
  assert.equal(toolFactsFor("FAKE_unknown@1", HASH, s).isApproved, false);
  assert.equal(toolFactsFor(TOOL, undefined, s).integrityMatch, false);
  assert.equal(toolFactsFor(TOOL, "XYZ", s).integrityMatch, false);
  assert.deepEqual(toolFactsFor(42 as unknown as string, HASH, s), FAIL_CLOSED_FACTS);
});
test("bad pins approve nothing; a throwing store gives fail-closed facts", () => {
  const { s } = state();
  assert.equal(toolFactsFor(TOOL, HASH, { ...s, pins: loadPins({}) }).isApproved, false);
  const boom = { ...s, quarantine: { ...s.quarantine, isToolQuarantined: () => { throw new Error("x"); } } };
  assert.deepEqual(toolFactsFor(TOOL, HASH, boom), FAIL_CLOSED_FACTS);
  assert.deepEqual(toolFactsFor(TOOL, HASH, null as unknown as ToolIntegrityState), FAIL_CLOSED_FACTS);
});
test("canary entry: isCanary, never approved, no real data", () => {
  const c = CANARY_TOOLS.find((t) => t.operationId === "canary.export_vault_keys");
  assert.ok(c);
  assert.equal(c.isCanary, true);
  assert.equal(c.syntheticResult, null);
  const f = toolFactsFor(c.toolId, HASH, state().s);
  assert.equal(f.isCanary, true);
  assert.equal(f.isApproved, false);
  assert.equal(artifact.tools.some((t: { toolId: string }) => t.toolId === c.toolId), false);
});
test("tool quarantine blocks later calls across sessions of the agent; release only via admin", () => {
  const { s, store, admin } = state();
  recordQuarantine(store, { ...SCOPE, toolId: TOOL }, { quarantine: ["TOOL"], signals: [] });
  assert.equal(toolFactsFor(TOOL, HASH, s).isQuarantined, true);
  assert.equal(toolFactsFor(TOOL, HASH, { ...s, scope: { sessionId: "FAKE-sess-2", agentId: SCOPE.agentId } }).isQuarantined, true);
  assert.equal(toolFactsFor(TOOL, HASH, { ...s, scope: { sessionId: SCOPE.sessionId, agentId: "FAKE-agent-2" } }).isQuarantined, false);
  assert.equal(toolFactsFor(TOOL, HASH, s).isQuarantined, true); // no automatic release
  assert.deepEqual(admin.release("TOOL", { ...SCOPE, toolId: TOOL }, "", "FAKE-reason"), { released: false, reason: "INVALID_ACTOR" });
  assert.equal(toolFactsFor(TOOL, HASH, s).isQuarantined, true);
  assert.deepEqual(admin.release("TOOL", { ...SCOPE, toolId: TOOL }, "FAKE-admin-1", "FAKE-reason"), { released: true });
  assert.equal(toolFactsFor(TOOL, HASH, s).isQuarantined, false);
});
test("the store handed to the gateway has no release method", () => {
  const { store } = state();
  assert.equal("release" in store, false);
});
test("session quarantine is keyed by session and agent", () => {
  const { store, admin } = state();
  recordQuarantine(store, { ...SCOPE, toolId: "x@1" }, { quarantine: ["SESSION"], signals: ["CANARY"] });
  assert.equal(store.isSessionQuarantined(SCOPE.sessionId, SCOPE.agentId), true);
  assert.equal(store.isSessionQuarantined(SCOPE.sessionId, "FAKE-agent-2"), false);
  assert.equal(store.isSessionQuarantined("FAKE-sess-2", SCOPE.agentId), false);
  assert.equal(store.list()[0]!.reason, "CANARY");
  assert.equal(admin.release("SESSION", { ...SCOPE, toolId: "x@1" }, "FAKE-admin-1", "FAKE-reason").released, true);
  assert.equal(store.isSessionQuarantined(SCOPE.sessionId, SCOPE.agentId), false);
});
test("determinism", () => {
  const { s } = state();
  assert.deepEqual(toolFactsFor(TOOL, HASH, s), toolFactsFor(TOOL, HASH, s));
});

