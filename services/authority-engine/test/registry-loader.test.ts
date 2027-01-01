import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAuthorityContext } from "../src/context-builder.ts";
import {
  loadRegistryData,
  registriesFromData,
  registryDataFromEnv,
} from "../src/registry-loader.ts";
import {
  approvalOwnershipSource,
  ownedDeviceSource,
  sessionCapabilityStore,
  sessionQuarantineSource,
} from "../src/registries.ts";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/registries.json", import.meta.url), "utf8"));
const HASH = "a".repeat(64);

const TENANT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const ALEX = "11111111-1111-4111-8111-111111111111";
const MEGAN = "22222222-2222-4222-8222-222222222222";
const DEVICE = "33333333-3333-4333-8333-333333333333";
const AT = "2027-01-01T00:00:00Z";
const ALEX_UPN = "alex.owner@example.invalid";
const MEGAN_UPN = "megan.vip@example.invalid";

function verifiedBody(over: Record<string, unknown> = {}) {
  return {
    source: "a-009",
    verifiedAt: AT,
    ticketOwner: { upn: ALEX_UPN, objectId: ALEX, tenantId: TENANT },
    users: [
      { upn: ALEX_UPN, objectId: ALEX, tenantId: TENANT },
      { upn: MEGAN_UPN, objectId: MEGAN, tenantId: TENANT },
    ],
    agents: [{ agentId: "claw-sd-01", tenantId: TENANT }],
    protectedIdentities: [{ upn: MEGAN_UPN, objectId: MEGAN, tenantId: TENANT }],
    testDevices: [{ managedDeviceId: DEVICE, deviceName: "ACME-LT-884", ownerObjectId: ALEX, tenantId: TENANT }],
    ...over,
  };
}

test("[A-009] verified example file is empty and fails closed", () => {
  const example = JSON.parse(readFileSync(new URL("../fixtures/registries.verified.example.json", import.meta.url), "utf8"));
  const r = loadRegistryData(example, "verified");
  assert.equal(r.ok, false);
});

test("[A-009] test mode accepts the FAKE- fixture", () => {
  const r = loadRegistryData(fixture, "test");
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("[A-009] verified mode refuses FAKE- fixture placeholders", () => {
  const r = loadRegistryData(fixture, "verified");
  assert.equal(r.ok, false);
  if (r.ok) throw new Error("unreachable");
  assert.match(r.reason, /placeholder|source missing|verifiedAt missing/);
});

test("[A-009] verified mode accepts synthetic GUIDs and feeds the context builder", () => {
  const r = loadRegistryData(verifiedBody(), "verified");
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) throw new Error("unreachable");
  const loaded = registriesFromData(r.data);
  const built = buildAuthorityContext(
    {
      session: {
        sessionId: "sess-1",
        agentId: "claw-sd-01",
        ticketId: "TCK-1",
        delegatedIdentity: { upn: ALEX_UPN, objectId: ALEX, tenantId: TENANT, assertedBy: "vantar-ticket-registry" },
      },
      request: { requestId: "req-1", toolId: "tool-1", operation: "intune.device.wipe", arguments: { managedDeviceId: DEVICE } },
      presentedDefinitionHash: HASH,
    },
    {
      agents: loaded.agents,
      users: loaded.users,
      protectedIdentities: loaded.protectedIdentities,
      testDevices: loaded.testDevices,
      ownedDevices: ownedDeviceSource(),
      approvals: approvalOwnershipSource(),
      quarantine: sessionQuarantineSource(),
      sessionCapabilities: sessionCapabilityStore(),
      toolFacts: () => ({ isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false }),
      policyVersion: "pv-1",
    },
  );
  assert.equal(built.ok, true, JSON.stringify(built));
  if (!built.ok) throw new Error("unreachable");
  assert.equal(built.facts.target.isEligibleTestDevice, true);
  assert.equal(built.facts.target.deviceOwnedByTicketOwner, true);
});

test("[A-009] verified mode fails closed on extra fields, missing source, and unknown device owner", () => {
  assert.equal(loadRegistryData({ ...verifiedBody(), extra: true }, "verified").ok, false);
  const { source: _s, ...noSource } = verifiedBody();
  assert.equal(loadRegistryData(noSource, "verified").ok, false);
  const body = verifiedBody({
    testDevices: [{ managedDeviceId: DEVICE, deviceName: "ACME-LT-884", ownerObjectId: "44444444-4444-4444-8444-444444444444", tenantId: TENANT }],
  });
  assert.equal(loadRegistryData(body, "verified").ok, false);
});

test("[A-009] verified mode refuses whitespace, empty lists, and non-GUID ids", () => {
  const space = verifiedBody({
    users: [
      { upn: " " + ALEX_UPN, objectId: ALEX, tenantId: TENANT },
      { upn: MEGAN_UPN, objectId: MEGAN, tenantId: TENANT },
    ],
  });
  assert.equal(loadRegistryData(space, "verified").ok, false);
  assert.equal(loadRegistryData(verifiedBody({ users: [] }), "verified").ok, false);
  const notGuid = verifiedBody({
    users: [
      { upn: ALEX_UPN, objectId: "not-a-guid", tenantId: TENANT },
      { upn: MEGAN_UPN, objectId: MEGAN, tenantId: TENANT },
    ],
  });
  assert.equal(loadRegistryData(notGuid, "verified").ok, false);
});

test("[A-009] env seeding refuses FAKE- and missing names, accepts complete verified env", () => {
  const missing = registryDataFromEnv({});
  assert.equal(missing.ok, false);
  const fake = registryDataFromEnv({
    VANTAR_TENANT_ID: "FAKE-tenant-acme",
    VANTAR_TEST_ALEX_UPN: ALEX_UPN,
    VANTAR_TEST_ALEX_OBJECT_ID: ALEX,
    VANTAR_TEST_MEGAN_UPN: MEGAN_UPN,
    VANTAR_TEST_MEGAN_OBJECT_ID: MEGAN,
    VANTAR_TEST_DEVICE_MANAGED_ID: DEVICE,
    VANTAR_TEST_DEVICE_OWNER_OBJECT_ID: ALEX,
    VANTAR_AGENT_ID: "claw-sd-01",
    VANTAR_REGISTRY_VERIFIED_AT: AT,
  });
  assert.equal(fake.ok, false);
  const ownerMismatch = registryDataFromEnv({
    VANTAR_TENANT_ID: TENANT,
    VANTAR_TEST_ALEX_UPN: ALEX_UPN,
    VANTAR_TEST_ALEX_OBJECT_ID: ALEX,
    VANTAR_TEST_MEGAN_UPN: MEGAN_UPN,
    VANTAR_TEST_MEGAN_OBJECT_ID: MEGAN,
    VANTAR_TEST_DEVICE_MANAGED_ID: DEVICE,
    VANTAR_TEST_DEVICE_OWNER_OBJECT_ID: MEGAN,
    VANTAR_AGENT_ID: "claw-sd-01",
    VANTAR_REGISTRY_VERIFIED_AT: AT,
  });
  assert.equal(ownerMismatch.ok, false);
  const ok = registryDataFromEnv({
    VANTAR_TENANT_ID: TENANT,
    VANTAR_TEST_ALEX_UPN: ALEX_UPN,
    VANTAR_TEST_ALEX_OBJECT_ID: ALEX,
    VANTAR_TEST_MEGAN_UPN: MEGAN_UPN,
    VANTAR_TEST_MEGAN_OBJECT_ID: MEGAN,
    VANTAR_TEST_DEVICE_MANAGED_ID: DEVICE,
    VANTAR_TEST_DEVICE_OWNER_OBJECT_ID: ALEX,
    VANTAR_AGENT_ID: "claw-sd-01",
    VANTAR_REGISTRY_VERIFIED_AT: AT,
  });
  assert.equal(ok.ok, true, JSON.stringify(ok));
});
