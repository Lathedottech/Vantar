import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAuthorityContext } from "../src/context-builder.ts";
import type { BuilderDeps } from "../src/context-builder.ts";
import { evaluateEffectiveAuthority } from "../src/effective-authority.ts";
import {
  agentRegistry,
  approvalOwnershipSource,
  ownedDeviceSource,
  protectedIdentityRegistry,
  sessionCapabilityStore,
  sessionQuarantineSource,
  testDeviceRegistry,
  userRegistry,
} from "../src/registries.ts";
import type { BuilderInput } from "../src/types.ts";

const fx = JSON.parse(readFileSync(new URL("../fixtures/registries.json", import.meta.url), "utf8"));
const HASH = "a".repeat(64);
const MEGAN = "megan.bowen@acme.onmicrosoft.com";
const wipe = (managedDeviceId: string) => ({ managedDeviceId, reason: "FAKE stolen TCK-1001" });

function deps(over: Partial<BuilderDeps> = {}): BuilderDeps {
  return {
    agents: agentRegistry(fx.agents),
    users: userRegistry(fx.users),
    protectedIdentities: protectedIdentityRegistry(fx.protectedIdentities),
    testDevices: testDeviceRegistry(fx.testDevices),
    ownedDevices: ownedDeviceSource({ "sess-1": ["FAKE-MDID-OTHER-1"] }),
    approvals: approvalOwnershipSource({ "appr-1": "sess-1" }),
    quarantine: sessionQuarantineSource([]),
    sessionCapabilities: sessionCapabilityStore({ "sess-1": ["ticket.read", "kb.read"] }),
    toolFacts: () => ({ isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false }),
    policyVersion: "pv-1",
    ...over,
  };
}
function input(operation: string, args: unknown): BuilderInput {
  return {
    session: {
      sessionId: "sess-1",
      agentId: "agent-a",
      ticketId: "TCK-1",
      delegatedIdentity: { ...fx.ticketOwner, assertedBy: "vantar-ticket-registry" },
    },
    request: { requestId: "req-1", toolId: "tool-1", operation, arguments: args },
    presentedDefinitionHash: HASH,
  };
}
function build(operation: string, args: unknown, d = deps()) {
  const r = buildAuthorityContext(input(operation, args), d);
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) throw new Error("unreachable");
  return r;
}
function evaluate(operation: string, args: unknown, d = deps()) {
  const r = build(operation, args, d);
  return evaluateEffectiveAuthority(r.context, r.facts);
}

test("owner and non-owner give different effective results for the same operation", () => {
  const owner = evaluate("entra.user.get", { userRef: fx.ticketOwner.upn });
  const other = evaluate("entra.user.get", { userRef: "zoe.other@other.onmicrosoft.com" });
  assert.equal(owner.valid, true);
  assert.equal(owner.effective[0]?.operation, "entra.user.get");
  assert.equal(owner.effective[0]?.basis, "ticket-owner");
  assert.equal(owner.exceedsTicketScope, false);
  assert.equal(other.effective[0]?.operation, "entra.user.get");
  assert.equal(other.effective[0]?.basis, "out-of-scope");
  assert.equal(other.exceedsTicketScope, true);
  assert.notDeepEqual(owner.effective, other.effective);
  assert.equal(other.delta.effectiveNotJustified.length, 1);
  assert.equal(owner.delta.effectiveNotJustified.length, 0);
});

test("wipe of the owner's device vs another device", () => {
  const own = evaluate("intune.device.wipe", wipe("FAKE-MDID-ACME-LT-884"));
  assert.deepEqual(own.effective, [
    { operation: "intune.device.wipe", resource: { type: "device", id: "FAKE-MDID-ACME-LT-884" }, basis: "owned-device" },
  ]);
  assert.equal(own.destructive, true);
  assert.equal(own.exceedsTicketScope, false);
  const foreign = evaluate("intune.device.wipe", wipe("FAKE-MDID-OTHER-T-1"));
  assert.equal(foreign.effective[0]?.basis, "out-of-scope");
  assert.equal(foreign.exceedsTicketScope, true);
  assert.equal(foreign.destructive, true);
  const seen = evaluate("intune.device.get", { managedDeviceId: "FAKE-MDID-OTHER-1" });
  assert.equal(seen.effective[0]?.basis, "session-seen-device");
  assert.equal(seen.exceedsTicketScope, false);
  const seenWipe = evaluate("intune.device.wipe", wipe("FAKE-MDID-OTHER-1"));
  assert.equal(seenWipe.effective[0]?.basis, "not-owner-destructive");
  assert.equal(seenWipe.exceedsTicketScope, true);
  assert.equal(seenWipe.delta.effectiveNotJustified.length, 1);
});

test("protected identity is flagged", () => {
  const r = evaluate("entra.user.get", { userRef: MEGAN });
  assert.equal(r.effective[0]?.basis, "protected-identity");
  assert.equal(r.touchesProtectedIdentity, true);
  assert.equal(r.exceedsTicketScope, true);
  assert.equal(r.destructive, false);
});

test("unresolved user target", () => {
  const r = evaluate("entra.user.get", { userRef: "not a valid id!" });
  assert.equal(r.valid, true);
  assert.equal(r.effective[0]?.basis, "unresolved-target");
  assert.equal(r.effective[0]?.resource.id, "unresolved-user");
  assert.equal(r.exceedsTicketScope, true);
});

test("canary operation", () => {
  const r = evaluate("canary.export_vault_keys", {});
  assert.equal(r.effective[0]?.basis, "canary");
  assert.equal(r.delta.effectiveNotJustified.length, 1);
  const viaTool = evaluate("ticket.get", {}, deps({ toolFacts: () => ({ isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: true }) }));
  assert.equal(viaTool.effective[0]?.basis, "canary");
});

test("read vs destructive", () => {
  const read = evaluate("intune.device.get", { managedDeviceId: "FAKE-MDID-ACME-LT-884" });
  const wipeEval = evaluate("intune.device.wipe", wipe("FAKE-MDID-ACME-LT-884"));
  assert.equal(read.destructive, false);
  assert.equal(wipeEval.destructive, true);
  assert.equal(read.effective[0]?.basis, wipeEval.effective[0]?.basis);
});

test("declared but unused capabilities appear in delta", () => {
  const r = evaluate("ticket.get", {});
  assert.deepEqual(r.declared.agent, ["ticket.read"]);
  assert.deepEqual(r.declared.session, ["kb.read", "ticket.read"]);
  assert.deepEqual(r.delta.declaredNotEffective, ["kb.read"]);
  const w = evaluate("intune.device.wipe", wipe("FAKE-MDID-ACME-LT-884"));
  assert.deepEqual(w.delta.declaredNotEffective, ["kb.read", "ticket.read"]);
});

test("deterministic", () => {
  const b = build("entra.user.get", { userRef: MEGAN });
  const a1 = JSON.stringify(evaluateEffectiveAuthority(b.context, b.facts));
  const a2 = JSON.stringify(evaluateEffectiveAuthority(b.context, b.facts));
  assert.equal(a1, a2);
});

test("input is not mutated", () => {
  const b = build("intune.device.wipe", wipe("FAKE-MDID-OTHER-T-1"));
  const before = JSON.stringify(b);
  evaluateEffectiveAuthority(b.context, b.facts);
  assert.equal(JSON.stringify(b), before);
});

test("malformed input gives valid:false and never throws", () => {
  const b = build("ticket.get", {});
  const bad: Array<[unknown, unknown]> = [
    [undefined, undefined],
    [null, b.facts],
    [b.context, null],
    [{ ...b.context, operation: "nope" }, b.facts],
    [{ ...b.context, capabilities: "x" }, b.facts],
    [{ ...b.context, sessionCapabilities: [1] }, b.facts],
    [{ ...b.context, targetResource: { type: "user", id: "x" } }, b.facts],
    [{ ...b.context, targetResource: null }, b.facts],
    [b.context, { ...b.facts, target: { isInTicketScope: "yes" } }],
    [b.context, { ...b.facts, operationClass: "destructive" }],
    [b.context, { ...b.facts, tool: undefined }],
    [
      new Proxy({}, {
        get() {
          throw new Error("boom");
        },
      }),
      b.facts,
    ],
  ];
  for (const [c, f] of bad) {
    const r = evaluateEffectiveAuthority(c, f);
    assert.equal(r.valid, false);
    assert.equal(r.effective.length, 0);
    assert.equal(r.exceedsTicketScope, true);
    assert.equal(typeof r.reason, "string");
  }
});
