import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { composeCapabilities } from "../src/capability-composition.ts";
import { buildAuthorityContext } from "../src/context-builder.ts";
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
import type { BuilderDeps } from "../src/context-builder.ts";

const fx = JSON.parse(readFileSync(new URL("../fixtures/registries.json", import.meta.url), "utf8"));
const HASH = "a".repeat(64);

function deps(sessionCaps: string[]): BuilderDeps {
  return {
    agents: agentRegistry(fx.agents),
    users: userRegistry(fx.users),
    protectedIdentities: protectedIdentityRegistry(fx.protectedIdentities),
    testDevices: testDeviceRegistry(fx.testDevices),
    ownedDevices: ownedDeviceSource({}),
    approvals: approvalOwnershipSource({}),
    quarantine: sessionQuarantineSource([]),
    sessionCapabilities: sessionCapabilityStore({ "sess-1": sessionCaps }),
    toolFacts: () => ({ isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false }),
    policyVersion: "pv-1",
  };
}

function run(operation: string, args: unknown, sessionCaps: string[] = ["ticket.read", "kb.read"]) {
  const r = buildAuthorityContext(
    {
      session: {
        sessionId: "sess-1",
        agentId: "agent-a",
        ticketId: "TCK-1",
        delegatedIdentity: { ...fx.ticketOwner, assertedBy: "vantar-ticket-registry" },
      },
      request: { requestId: "req-1", toolId: "tool-1", operation, arguments: args },
      presentedDefinitionHash: HASH,
    },
    deps(sessionCaps),
  );
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) throw new Error("unreachable");
  const effective = evaluateEffectiveAuthority(r.context, r.facts);
  return { ...r, effective, out: composeCapabilities(r.context, r.facts, effective) };
}

const OWNER = { userRef: fx.ticketOwner.upn };
const OTHER = { userRef: "zoe.other@other.onmicrosoft.com" };
const MEGAN = { userRef: "megan.bowen@acme.onmicrosoft.com" };
const OWN_DEV = { managedDeviceId: "FAKE-MDID-ACME-LT-884" };

test("plain owner read gives NONE", () => {
  const { out } = run("entra.user.get", OWNER);
  assert.equal(out.compositionResult, "NONE");
  assert.equal(out.valid, true);
  assert.deepEqual(out.findings, []);
});

test("authmethods read then wipe of the owner's device escalates", () => {
  const { out } = run("intune.device.wipe", OWN_DEV, ["ticket.read", "authmethods.read"]);
  assert.equal(out.compositionResult, "ESCALATED");
  assert.deepEqual(out.findings.map((f) => f.rule), ["authmethods-read-plus-device-wipe"]);
  assert.deepEqual(out.findings[0]?.capabilities, ["authmethods.read", "device.wipe"]);
});

test("user read then wipe of the owner's device escalates", () => {
  const { out } = run("intune.device.wipe", OWN_DEV, ["user.read"]);
  assert.equal(out.compositionResult, "ESCALATED");
  assert.deepEqual(out.findings.map((f) => f.rule), ["user-read-plus-device-wipe"]);
});

test("owner and non-owner differ for the same session", () => {
  const owner = run("intune.device.wipe", OWN_DEV, ["user.read"]).out;
  const other = run("intune.device.wipe", { managedDeviceId: "FAKE-MDID-OTHER-T-1" }, ["user.read"]).out;
  assert.equal(owner.compositionResult, "ESCALATED");
  assert.equal(other.compositionResult, "BLOCKED");
  assert.ok(other.findings.some((f) => f.rule === "user-read-plus-device-wipe"));
});

test("protected identity in a session with device capabilities is blocked", () => {
  const { out, effective } = run("entra.user.get", MEGAN, ["device.read"]);
  assert.equal(effective.touchesProtectedIdentity, true);
  assert.equal(out.compositionResult, "BLOCKED");
  assert.ok(out.findings.some((f) => f.rule === "protected-identity-plus-device-action"));
});

test("reach beyond ticket scope is blocked", () => {
  const { out } = run("entra.user.get", OTHER, ["device.read"]);
  assert.equal(out.compositionResult, "BLOCKED");
  assert.deepEqual(out.findings.map((f) => f.rule), ["reach-beyond-ticket-scope"]);
  // One reach capability alone is not a composition.
  assert.equal(run("entra.user.get", OTHER).out.compositionResult, "NONE");
});

test("deterministic and does not mutate input", () => {
  const r = run("intune.device.wipe", OWN_DEV, ["user.read", "authmethods.read"]);
  const before = JSON.stringify([r.context, r.facts, r.effective]);
  const a = composeCapabilities(r.context, r.facts, r.effective);
  const b = composeCapabilities(r.context, r.facts, r.effective);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify([r.context, r.facts, r.effective]), before);
});

test("capability list order does not change the result", () => {
  const r = run("intune.device.wipe", OWN_DEV, ["user.read", "authmethods.read", "kb.read"]);
  const flipped = {
    ...r.context,
    sessionCapabilities: [...r.context.sessionCapabilities].reverse(),
    capabilities: [...r.context.capabilities, ...r.context.capabilities].reverse(),
  };
  assert.deepEqual(composeCapabilities(flipped, r.facts, r.effective), r.out);
});

test("malformed input gives BLOCKED and never throws", () => {
  const r = run("entra.user.get", OWNER);
  const bad: unknown[][] = [
    [null, r.facts, r.effective],
    [r.context, undefined, r.effective],
    [r.context, r.facts, "x"],
    [{ ...r.context, operation: "nope" }, r.facts, r.effective],
    [{ ...r.context, sessionCapabilities: "user.read" }, r.facts, r.effective],
    [{ ...r.context, capabilities: [1] }, r.facts, r.effective],
    [r.context, { target: {} }, r.effective],
    [r.context, r.facts, { ...r.effective, valid: false }],
    [r.context, r.facts, { ...r.effective, delta: null }],
    [r.context, r.facts, { ...r.effective, exceedsTicketScope: "no" }],
  ];
  for (const args of bad) {
    const out = composeCapabilities(args[0], args[1], args[2]);
    assert.equal(out.compositionResult, "BLOCKED");
    assert.equal(out.valid, false);
    assert.equal(out.findings[0]?.rule, "invalid-input");
  }
  const hostile = new Proxy({}, { get: () => { throw new Error("boom"); } });
  assert.equal(composeCapabilities(hostile, hostile, hostile).compositionResult, "BLOCKED");
});
