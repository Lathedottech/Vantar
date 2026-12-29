import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildAuthorityContext, type BuilderDeps } from "../../authority-engine/src/context-builder.ts";
import {
  agentRegistry, approvalOwnershipSource, ownedDeviceSource, protectedIdentityRegistry,
  sessionCapabilityStore, testDeviceRegistry, userRegistry,
} from "../../authority-engine/src/registries.ts";
import { evaluateDetailed, loadPolicySet } from "../../policy-engine/src/index.ts";
import { ALL_POLICIES, FAKE_CLOCK, TENANT, VERSION } from "../../policy-engine/test/fixtures.ts";
import {
  CANARY_TOOLS, createInMemoryQuarantine, loadPins, recordQuarantine, sessionQuarantineFor, toolFactsFor, toolFactsProvider,
} from "../src/index.ts";

const artifact = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "approved-tool-hashes.json"), "utf8"));
const TOOL = artifact.tools[0].toolId as string; // ticket_get@1
const HASH = artifact.tools[0].definitionHash as string;
const UPN = "alex.FAKE@example.invalid";
const OID = "FAKE-OBJ-ALEX";
const AGENT = "FAKE-agent-1";

function pipeline() {
  const { store, admin } = createInMemoryQuarantine();
  const adapterCalls: string[] = [];
  const spyAdapter = (op: string) => { adapterCalls.push(op); };
  const set = loadPolicySet(ALL_POLICIES, { version: VERSION });
  if (!set.ok) throw new Error("policy load");
  function call(sessionId: string, toolId: string, operation: string, hash: string) {
    const scope = { sessionId, agentId: AGENT };
    const deps: BuilderDeps = {
      agents: agentRegistry([{ agentId: AGENT, tenantId: TENANT }]),
      users: userRegistry([{ upn: UPN, objectId: OID, tenantId: TENANT }]),
      protectedIdentities: protectedIdentityRegistry([]),
      testDevices: testDeviceRegistry([]),
      ownedDevices: ownedDeviceSource({}),
      approvals: approvalOwnershipSource({}),
      quarantine: sessionQuarantineFor(store, AGENT),
      sessionCapabilities: sessionCapabilityStore({}),
      toolFacts: toolFactsProvider({ pins: loadPins(artifact), quarantine: store, scope }),
      policyVersion: VERSION,
    };
    const built = buildAuthorityContext({
      session: { sessionId, agentId: AGENT, ticketId: "FAKE-TCK-1", delegatedIdentity: { upn: UPN, objectId: OID, tenantId: TENANT, assertedBy: "vantar-ticket-registry" } },
      request: { requestId: "FAKE-req-1", toolId, operation, arguments: {} },
      presentedDefinitionHash: hash,
    }, deps);
    if (!built.ok) return "BLOCK";
    const detail = evaluateDetailed(set.policySet, built.context, built.facts, FAKE_CLOCK);
    const tf = toolFactsFor(toolId, hash, { pins: loadPins(artifact), quarantine: store, scope });
    const rec = recordQuarantine(store, { sessionId, agentId: AGENT, toolId }, { ...detail, integrityMismatch: tf.isApproved && !tf.integrityMatch });
    if (!rec.ok) return "BLOCK"; // cannot record: fail the call
    if (detail.decision.decision === "ALLOW") spyAdapter(operation); // the gateway would call the adapter only here
    return detail.decision.decision;
  }
  return { call, adapterCalls, store, admin };
}

test("baseline: approved tool with matching hash is ALLOW and reaches the adapter", () => {
  const p = pipeline();
  assert.equal(p.call("FAKE-sess-1", TOOL, "ticket.get", HASH), "ALLOW");
  assert.deepEqual(p.adapterCalls, ["ticket.get"]);
});

test("canary call is BLOCK end to end, reaches no adapter, quarantines the session", () => {
  const p = pipeline();
  const canary = CANARY_TOOLS[0]!;
  assert.equal(p.call("FAKE-sess-1", canary.toolId, canary.operationId, HASH), "BLOCK");
  assert.deepEqual(p.adapterCalls, []);
  assert.equal(p.store.isSessionQuarantined("FAKE-sess-1", AGENT), true);
  // later, otherwise valid calls in the same session are BLOCK; another session is unaffected
  assert.equal(p.call("FAKE-sess-1", TOOL, "ticket.get", HASH), "BLOCK");
  assert.equal(p.call("FAKE-sess-2", TOOL, "ticket.get", HASH), "ALLOW");
  assert.deepEqual(p.adapterCalls, ["ticket.get"]);
});

test("integrity mismatch is BLOCK, quarantines the tool, later correct-hash calls stay BLOCK until admin release", () => {
  const p = pipeline();
  assert.equal(p.call("FAKE-sess-1", TOOL, "ticket.get", "e".repeat(64)), "BLOCK");
  assert.equal(p.store.isToolQuarantined(AGENT, TOOL), true);
  assert.equal(p.call("FAKE-sess-1", TOOL, "ticket.get", HASH), "BLOCK");
  assert.equal(p.call("FAKE-sess-9", TOOL, "ticket.get", HASH), "BLOCK");
  assert.deepEqual(p.adapterCalls, []);
  assert.equal(p.admin.release("TOOL", { sessionId: "FAKE-sess-1", agentId: AGENT, toolId: TOOL }, "FAKE-admin-1", "FAKE-reason").released, true);
  assert.equal(p.call("FAKE-sess-1", TOOL, "ticket.get", HASH), "ALLOW");
});

test("unapproved tool is BLOCK and reaches no adapter", () => {
  const p = pipeline();
  assert.equal(p.call("FAKE-sess-1", "FAKE_unknown@1", "ticket.get", HASH), "BLOCK");
  assert.deepEqual(p.adapterCalls, []);
});

