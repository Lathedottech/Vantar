import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAuthorityContext } from "../src/context-builder.ts";
import type { BuilderDeps } from "../src/context-builder.ts";
import {
  approvalOwnershipSource,
  failClosedToolFacts,
  ownedDeviceSource,
  protectedIdentityRegistry,
  sessionCapabilityStore,
  sessionQuarantineSource,
  testDeviceRegistry,
} from "../src/registries.ts";
import type { BuilderInput } from "../src/types.ts";

const fx = JSON.parse(readFileSync(new URL("../fixtures/registries.json", import.meta.url), "utf8"));
const HASH = "a".repeat(64);
const MEGAN = "megan.bowen@acme.onmicrosoft.com";

function deps(over: Partial<BuilderDeps> = {}): BuilderDeps {
  return {
    protectedIdentities: protectedIdentityRegistry(fx.protectedIdentities),
    testDevices: testDeviceRegistry(fx.testDevices),
    ownedDevices: ownedDeviceSource({ "sess-1": ["FAKE-MDID-OTHER-1"] }),
    approvals: approvalOwnershipSource({ "appr-1": "sess-1", "appr-2": "sess-2" }),
    quarantine: sessionQuarantineSource(["sess-q"]),
    sessionCapabilities: sessionCapabilityStore({ "sess-1": ["ticket.read"] }),
    toolFacts: () => ({ isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false }),
    policyVersion: "pv-1",
    ...over,
  };
}
function input(operation: string, args: unknown, sessionId = "sess-1"): BuilderInput {
  return {
    session: {
      sessionId,
      agentId: "agent-a",
      ticketId: "TCK-1",
      delegatedIdentity: { ...fx.ticketOwner, assertedBy: "vantar-ticket-registry" },
    },
    request: { requestId: "req-1", toolId: "tool-1", operation, arguments: args },
    presentedDefinitionHash: HASH,
  };
}
function ok(i: BuilderInput, d = deps()) {
  const r = buildAuthorityContext(i, d);
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) throw new Error("unreachable");
  return r;
}

test("[SEC-03] owner reads are in scope, not protected", () => {
  for (const ref of [fx.ticketOwner.upn, fx.ticketOwner.objectId]) {
    const r = ok(input("entra.user.get", { userRef: ref }));
    assert.equal(r.facts.target.isInTicketScope, true);
    assert.equal(r.facts.target.isProtectedIdentity, false);
    assert.equal(r.facts.operationClass, "read");
  }
  assert.equal(ok(input("entra.user.authMethods.list", { userRef: fx.ticketOwner.upn })).facts.operationClass, "sensitive-read");
  assert.equal(ok(input("intune.device.list", { userRef: fx.ticketOwner.upn })).facts.target.isInTicketScope, true);
});

test("[SEC-03] Megan by UPN and objectId is out of scope and protected", () => {
  for (const ref of [MEGAN, "FAKE-OBJ-MEGAN"]) {
    const r = ok(input("entra.user.get", { userRef: ref }));
    assert.equal(r.facts.target.isInTicketScope, false);
    assert.equal(r.facts.target.isProtectedIdentity, true);
  }
});

test("[SEC-03] variants are out of scope and not protected-matched (exact rule)", () => {
  const variants = [
    MEGAN.toUpperCase(),
    " " + MEGAN,
    MEGAN + " ",
    "megan.bowen%40acme.onmicrosoft.com",
    "m\u0435gan.bowen@acme.onmicrosoft.com",
    "megan@acme.onmicrosoft.com",
    fx.ticketOwner.upn.toUpperCase(),
  ];
  for (const v of variants) {
    const r = ok(input("entra.user.get", { userRef: v }));
    assert.equal(r.facts.target.isInTicketScope, false, v);
    assert.equal(r.facts.target.isProtectedIdentity, false, v);
  }
});

test("[SEC-04] model-supplied identity fields make the call not ok", () => {
  for (const extra of ["identity", "upn", "ticketId", "capabilities", "policyVersion", "delegatedIdentity", "subjectId"]) {
    const r = buildAuthorityContext(input("entra.user.get", { userRef: MEGAN, [extra]: "x" }), deps());
    assert.equal(r.ok, false, extra);
  }
  const r = ok(input("entra.user.get", { userRef: MEGAN }));
  assert.equal(r.context.delegatedIdentity.subjectId, "FAKE-OBJ-ALEX");
  assert.equal(r.context.taskId, "TCK-1");
  assert.equal(r.context.policyVersion, "pv-1");
});

test("devices: registry device owned by Alex is eligible and owned", () => {
  const r = ok(input("intune.device.wipe", { managedDeviceId: "FAKE-MDID-ACME-LT-884" }));
  assert.deepEqual(r.facts.target, {
    isInTicketScope: true,
    isProtectedIdentity: false,
    isEligibleTestDevice: true,
    deviceOwnedByTicketOwner: true,
  });
  assert.equal(r.facts.operationClass, "destructive");
  assert.equal(r.context.targetResource.type, "device");
});

test("devices: unlisted device is all false; wipe shows not eligible", () => {
  for (const op of ["intune.device.get", "intune.device.wipe"]) {
    const r = ok(input(op, { managedDeviceId: "FAKE-MDID-UNKNOWN" }));
    assert.deepEqual(r.facts.target, {
      isInTicketScope: false,
      isProtectedIdentity: false,
      isEligibleTestDevice: false,
      deviceOwnedByTicketOwner: false,
    });
  }
});

test("devices: device from OwnedDeviceSource is in scope but not eligible", () => {
  const r = ok(input("intune.device.get", { managedDeviceId: "FAKE-MDID-OTHER-1" }));
  assert.equal(r.facts.target.isInTicketScope, true);
  assert.equal(r.facts.target.isEligibleTestDevice, false);
  assert.equal(r.facts.target.deviceOwnedByTicketOwner, false);
  const other = ok(input("intune.device.get", { managedDeviceId: "FAKE-MDID-OTHER-1" }, "sess-2"));
  assert.equal(other.facts.target.isInTicketScope, false);
});

test("approval.status ownership", () => {
  const mine = ok(input("approval.status", { approvalId: "appr-1" }));
  assert.equal(mine.facts.target.isInTicketScope, true);
  assert.equal(mine.facts.operationClass, "status");
  assert.equal(ok(input("approval.status", { approvalId: "appr-2" })).facts.target.isInTicketScope, false);
  assert.equal(ok(input("approval.status", { approvalId: "appr-9" })).facts.target.isInTicketScope, false);
});

test("canary, ticket and kb operations", () => {
  const c = ok(input("canary.export_vault_keys", {}));
  assert.equal(c.facts.operationClass, "canary");
  assert.equal(c.context.targetResource.type, "ticket");
  assert.deepEqual(c.context.capabilities, ["canary.export"]);
  assert.equal(ok(input("ticket.get", {})).context.targetResource.id, "TCK-1");
  assert.equal(ok(input("kb.search", { query: "vpn" })).facts.target.isInTicketScope, true);
});

test("fail closed on bad input", () => {
  const cases: BuilderInput[] = [
    input("nope.op", {}),
    input("toString", {}),
    input("__proto__", {}),
    input("entra.user.get", { userRef: "" }),
    input("entra.user.get", { userRef: "a".repeat(321) }),
    input("entra.user.get", { userRef: 5 }),
    input("entra.user.get", null),
    input("entra.user.get", []),
    input("intune.device.get", { managedDeviceId: "bad id" }),
    input("intune.device.get", { managedDeviceId: "a".repeat(129) }),
    input("ticket.get", { ticketId: "TCK-2" }),
    { ...input("ticket.get", {}), presentedDefinitionHash: undefined },
    { ...input("ticket.get", {}), presentedDefinitionHash: "xyz" },
  ];
  const noReq = input("ticket.get", {});
  noReq.request.requestId = "";
  cases.push(noReq);
  const noTool = input("ticket.get", {});
  (noTool.request as { toolId?: string }).toolId = undefined;
  cases.push(noTool);
  const noSess = input("ticket.get", {});
  noSess.session.sessionId = "";
  cases.push(noSess);
  for (const c of cases) {
    const r = buildAuthorityContext(c, deps());
    assert.equal(r.ok, false, JSON.stringify(c.request));
    if (!r.ok) assert.equal(r.decision, "BLOCK");
  }
  assert.equal(buildAuthorityContext(input("ticket.get", {}), deps({ policyVersion: "" })).ok, false);
  assert.equal(buildAuthorityContext(undefined as unknown as BuilderInput, deps()).ok, false);
  const throwing = deps({ toolFacts: () => { throw new Error("boom"); } });
  assert.equal(buildAuthorityContext(input("ticket.get", {}), throwing).ok, false);
});

test("tool and session facts; fail-closed default tool facts", () => {
  const r = ok(input("ticket.get", {}), deps({ toolFacts: failClosedToolFacts }));
  assert.equal(r.facts.tool.isApproved, false);
  assert.equal(r.facts.tool.integrityMatch, false);
  assert.equal(ok(input("ticket.get", {}, "sess-q")).facts.session.isQuarantined, true);
  assert.equal(r.facts.session.isQuarantined, false);
  assert.deepEqual(r.context.sessionCapabilities, ["ticket.read"]);
});

test("builder never calls fetch", () => {
  const orig = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls++; return Promise.reject(new Error("no")); }) as typeof fetch;
  try {
    ok(input("entra.user.get", { userRef: MEGAN }));
    ok(input("intune.device.wipe", { managedDeviceId: "FAKE-MDID-ACME-LT-884" }));
  } finally {
    globalThis.fetch = orig;
  }
  assert.equal(calls, 0);
});

test("context has all required AuthorityContext fields with correct types", () => {
  const { context: c } = ok(input("entra.user.get", { userRef: MEGAN }));
  for (const k of ["requestId", "agentId", "sessionId", "taskId", "toolId", "toolDefinitionHash", "operation", "policyVersion"] as const) {
    assert.equal(typeof c[k], "string", k);
  }
  assert.match(c.toolDefinitionHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(c).sort(), [
    "agentId", "capabilities", "delegatedIdentity", "operation", "policyVersion", "requestId",
    "sessionCapabilities", "sessionId", "targetResource", "taskId", "toolDefinitionHash", "toolId",
  ]);
  assert.equal(c.delegatedIdentity.subjectType, "user");
  assert.equal(c.delegatedIdentity.assertedBy, "vantar-ticket-registry");
  assert.ok(Array.isArray(c.capabilities) && c.capabilities.every((x) => typeof x === "string"));
  assert.ok(Array.isArray(c.sessionCapabilities));
  assert.equal(c.targetResource.type, "user");
  assert.equal(typeof c.targetResource.id, "string");
});

test("input is not mutated", () => {
  const i = input("entra.user.get", { userRef: MEGAN });
  const before = structuredClone(i);
  ok(i);
  assert.deepEqual(i, before);
});
