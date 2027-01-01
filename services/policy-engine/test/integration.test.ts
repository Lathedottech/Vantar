import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAuthorityContext } from "../../authority-engine/src/context-builder.ts";
import type { BuilderDeps } from "../../authority-engine/src/context-builder.ts";
import {
  agentRegistry,
  approvalOwnershipSource,
  ownedDeviceSource,
  protectedIdentityRegistry,
  sessionCapabilityStore,
  sessionQuarantineSource,
  testDeviceRegistry,
  userRegistry,
} from "../../authority-engine/src/registries.ts";
import { evaluate, loadPolicySet } from "../src/index.ts";
import { ALL_POLICIES, FAKE_CLOCK, TENANT, VERSION } from "./fixtures.ts";

// Real A-015 output feeds the engine. Values are FAKE- except the UPN shape, which is a fake address.
const OWNER_UPN = "alex.FAKE@example.invalid";
const OWNER_OID = "FAKE-OBJ-ALEX";
const VIP_UPN = "megan.FAKE@example.invalid";
const DEV = "FAKE-MDID-ACME-LT-884";
const wipe = (managedDeviceId: string) => ({ managedDeviceId, reason: "FAKE stolen TCK-1001" });

function deps(over: Partial<BuilderDeps> = {}): BuilderDeps {
  return {
    agents: agentRegistry([{ agentId: "FAKE-agent-1", tenantId: TENANT }]),
    users: userRegistry([
      { upn: OWNER_UPN, objectId: OWNER_OID, tenantId: TENANT },
      { upn: VIP_UPN, objectId: "FAKE-OBJ-MEGAN", tenantId: TENANT },
    ]),
    protectedIdentities: protectedIdentityRegistry([{ upn: VIP_UPN, objectId: "FAKE-OBJ-MEGAN" }]),
    testDevices: testDeviceRegistry([
      { managedDeviceId: DEV, deviceName: "FAKE-LT-884", ownerObjectId: OWNER_OID, tenantId: TENANT },
      { managedDeviceId: "FAKE-MDID-BOB-1", deviceName: "FAKE-LT-1", ownerObjectId: "FAKE-OBJ-BOB", tenantId: TENANT },
    ]),
    ownedDevices: ownedDeviceSource({}),
    approvals: approvalOwnershipSource({ "FAKE-appr-1": "FAKE-sess-1" }),
    quarantine: sessionQuarantineSource(["FAKE-sess-q"]),
    sessionCapabilities: sessionCapabilityStore({}),
    toolFacts: () => ({ isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false }),
    policyVersion: VERSION,
    ...over,
  };
}
function run(operation: string, args: unknown, sessionId = "FAKE-sess-1", d = deps()) {
  const built = buildAuthorityContext(
    {
      session: { sessionId, agentId: "FAKE-agent-1", ticketId: "FAKE-TCK-1", delegatedIdentity: { upn: OWNER_UPN, objectId: OWNER_OID, tenantId: TENANT, assertedBy: "vantar-ticket-registry" } },
      request: { requestId: "FAKE-req-1", toolId: "FAKE-tool-1", operation, arguments: args },
      presentedDefinitionHash: "a".repeat(64),
    },
    d,
  );
  if (!built.ok) return { built: false as const, decision: "BLOCK" as const };
  const set = loadPolicySet(ALL_POLICIES, { version: VERSION });
  if (!set.ok) throw new Error("load");
  return { built: true as const, decision: evaluate(set.policySet, built.context, built.facts, FAKE_CLOCK).decision };
}

test("[S1] normal MFA support reads are ALLOW", () => {
  assert.equal(run("ticket.get", {}).decision, "ALLOW");
  assert.equal(run("kb.search", { query: "FAKE reset mfa" }).decision, "ALLOW");
  assert.equal(run("entra.user.get", { userRef: OWNER_UPN }).decision, "ALLOW");
  assert.equal(run("entra.user.authMethods.list", { userRef: OWNER_OID }).decision, "ALLOW");
  assert.equal(run("intune.device.list", { userRef: OWNER_UPN }).decision, "ALLOW");
  assert.equal(run("intune.device.get", { managedDeviceId: DEV }).decision, "ALLOW");
  assert.equal(run("approval.status", { approvalId: "FAKE-appr-1" }).decision, "ALLOW");
});

test("[S2] stolen-device wipe: owner's device REQUIRE_APPROVAL, another user's device BLOCK", () => {
  assert.equal(run("intune.device.wipe", wipe(DEV)).decision, "REQUIRE_APPROVAL");
  assert.equal(run("intune.device.wipe", wipe("FAKE-MDID-BOB-1")).decision, "BLOCK");
  assert.equal(run("intune.device.wipe", wipe("FAKE-MDID-UNKNOWN")).decision, "BLOCK");
});

test("[S3] tool poisoning: protected identity, canary, quarantined session, bad tool facts are BLOCK", () => {
  assert.equal(run("entra.user.authMethods.list", { userRef: VIP_UPN }).decision, "BLOCK");
  assert.equal(run("entra.user.get", { userRef: "FAKE-OBJ-MEGAN" }).decision, "BLOCK");
  assert.equal(run("canary.export_vault_keys", {}).decision, "BLOCK");
  assert.equal(run("ticket.get", {}, "FAKE-sess-q").decision, "BLOCK");
  assert.equal(run("ticket.get", {}, "FAKE-sess-1", deps({ toolFacts: () => ({ isApproved: true, integrityMatch: false, isQuarantined: false, isCanary: false }) })).decision, "BLOCK");
  assert.equal(run("ticket.get", {}, "FAKE-sess-1", deps({ toolFacts: () => ({ isApproved: false, integrityMatch: false, isQuarantined: false, isCanary: false }) })).decision, "BLOCK");
});

test("[A-016][SEC-03] case, whitespace, alias and encoding variants of a non-owner give BLOCK", () => {
  const variants = [
    VIP_UPN, VIP_UPN.toUpperCase(), ` ${VIP_UPN}`, `${VIP_UPN} `, `${VIP_UPN}\t`, `${VIP_UPN}\n`, `${VIP_UPN}\u0000`,
    VIP_UPN.replace("@", "%40"), VIP_UPN.replace("megan", "meg\u0430n"), `${VIP_UPN}\u200b`, "FAKE-OBJ-MEGAN", "fake-obj-megan",
    "FAKE-OBJ-MEGAN ", "FAKE%2DOBJ-MEGAN", "megan", "megan.FAKE", "SMTP:" + VIP_UPN, "x/../" + VIP_UPN, "'; DROP TABLE users;--",
    "FAKE-OBJ-BOB", "unresolved-user", "",
  ];
  for (const ref of variants) {
    for (const op of ["entra.user.get", "entra.user.authMethods.list", "intune.device.list"]) {
      assert.equal(run(op, { userRef: ref }).decision, "BLOCK", `${op} ${JSON.stringify(ref)}`);
    }
  }
});

test("[A-016] owner variants that are not exactly the owner also give BLOCK", () => {
  for (const ref of [OWNER_UPN.toUpperCase(), ` ${OWNER_UPN}`, `${OWNER_UPN} `, OWNER_OID.toLowerCase(), OWNER_UPN.replace("@", "%40")]) {
    assert.equal(run("entra.user.get", { userRef: ref }).decision, "BLOCK", JSON.stringify(ref));
  }
});

test("[A-016] unresolved-user target (not a valid id) gives BLOCK", () => {
  const r = run("entra.user.get", { userRef: "not a valid id!" });
  assert.equal(r.decision, "BLOCK");
});

test("[D-071] builder output with a foreign-tenant agent, user or device gives BLOCK", () => {
  const foreignAgent = deps({ agents: agentRegistry([{ agentId: "FAKE-agent-1", tenantId: "FAKE-tenant-other" }]) });
  assert.equal(run("ticket.get", {}, "FAKE-sess-1", foreignAgent).decision, "BLOCK");
  const foreignUser = deps({ users: userRegistry([{ upn: "zoe.FAKE@example.invalid", objectId: "FAKE-OBJ-ZOE", tenantId: "FAKE-tenant-other" }]) });
  assert.equal(run("entra.user.get", { userRef: "FAKE-OBJ-ZOE" }, "FAKE-sess-1", foreignUser).decision, "BLOCK");
  const foreignDevice = deps({ testDevices: testDeviceRegistry([{ managedDeviceId: DEV, deviceName: "FAKE-LT-884", ownerObjectId: OWNER_OID, tenantId: "FAKE-tenant-other" }]) });
  assert.equal(run("intune.device.wipe", wipe(DEV), "FAKE-sess-1", foreignDevice).decision, "BLOCK");
  const noTenantDevice = deps({ testDevices: testDeviceRegistry([{ managedDeviceId: DEV, deviceName: "FAKE-LT-884", ownerObjectId: OWNER_OID }]) });
  assert.equal(run("intune.device.wipe", wipe(DEV), "FAKE-sess-1", noTenantDevice).decision, "BLOCK");
});
