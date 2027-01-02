import type { AgentRecord, ProtectedIdentity, RegistryData, TestDevice, UserRecord } from "./registries.ts";
import {
  agentRegistry,
  protectedIdentityRegistry,
  testDeviceRegistry,
  userRegistry,
} from "./registries.ts";
import type { AgentRegistry, ProtectedIdentityRegistry, TestDeviceRegistry, UserRegistry } from "./registries.ts";

export type RegistryLoadMode = "test" | "verified";

export type RegistryLoadResult =
  | { ok: true; data: RegistryData }
  | { ok: false; reason: string };

export interface LoadedRegistries {
  data: RegistryData;
  users: UserRegistry;
  agents: AgentRegistry;
  protectedIdentities: ProtectedIdentityRegistry;
  testDevices: TestDeviceRegistry;
}

const FAKE = /FAKE-/i;
const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const UPN = /^[^\s@]+@[^\s@]+$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const ALLOWED_TOP = new Set(["_note", "ticketOwner", "users", "agents", "protectedIdentities", "testDevices", "verifiedAt", "source"]);
const USER_KEYS = new Set(["upn", "objectId", "tenantId"]);
const AGENT_KEYS = new Set(["agentId", "tenantId"]);
const PROTECTED_KEYS = new Set(["upn", "objectId", "tenantId"]);
const DEVICE_KEYS = new Set(["managedDeviceId", "deviceName", "ownerObjectId", "tenantId"]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function fail(reason: string): RegistryLoadResult {
  return { ok: false, reason };
}

function exactString(v: unknown, field: string): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof v !== "string") return fail(`${field} must be a string`);
  if (v.length < 1 || v.length > 200) return fail(`${field} length`);
  if (v !== v.trim() || /[\r\n\t]/.test(v)) return fail(`${field} has surrounding or inner whitespace`);
  return { ok: true, value: v };
}

function rejectFake(value: string, field: string, mode: RegistryLoadMode): RegistryLoadResult | undefined {
  if (mode === "verified" && FAKE.test(value)) return fail(`${field} looks like a test placeholder`);
  return undefined;
}

function requireGuid(value: string, field: string, mode: RegistryLoadMode): RegistryLoadResult | undefined {
  if (mode === "verified" && !GUID.test(value)) return fail(`${field} is not a GUID`);
  return undefined;
}

function keysOk(row: Record<string, unknown>, allowed: Set<string>, label: string): RegistryLoadResult | undefined {
  for (const k of Object.keys(row)) {
    if (!allowed.has(k)) return fail(`${label} has unexpected field ${k}`);
  }
  return undefined;
}

function parseUser(row: unknown, i: number, mode: RegistryLoadMode): { ok: true; value: UserRecord } | RegistryLoadResult {
  if (!isRecord(row)) return fail(`users[${i}] is not an object`);
  const unexpected = keysOk(row, USER_KEYS, `users[${i}]`);
  if (unexpected) return unexpected;
  const upn = exactString(row["upn"], `users[${i}].upn`);
  if (!upn.ok) return upn;
  const objectId = exactString(row["objectId"], `users[${i}].objectId`);
  if (!objectId.ok) return objectId;
  const tenantId = exactString(row["tenantId"], `users[${i}].tenantId`);
  if (!tenantId.ok) return tenantId;
  if (!UPN.test(upn.value)) return fail(`users[${i}].upn is not a UPN`);
  const fake =
    rejectFake(upn.value, `users[${i}].upn`, mode) ??
    rejectFake(objectId.value, `users[${i}].objectId`, mode) ??
    rejectFake(tenantId.value, `users[${i}].tenantId`, mode);
  if (fake) return fake;
  const guid =
    requireGuid(objectId.value, `users[${i}].objectId`, mode) ??
    requireGuid(tenantId.value, `users[${i}].tenantId`, mode);
  if (guid) return guid;
  return { ok: true, value: { upn: upn.value, objectId: objectId.value, tenantId: tenantId.value } };
}

function parseAgent(row: unknown, i: number, mode: RegistryLoadMode): { ok: true; value: AgentRecord } | RegistryLoadResult {
  if (!isRecord(row)) return fail(`agents[${i}] is not an object`);
  const unexpected = keysOk(row, AGENT_KEYS, `agents[${i}]`);
  if (unexpected) return unexpected;
  const agentId = exactString(row["agentId"], `agents[${i}].agentId`);
  if (!agentId.ok) return agentId;
  const tenantId = exactString(row["tenantId"], `agents[${i}].tenantId`);
  if (!tenantId.ok) return tenantId;
  const fake =
    rejectFake(agentId.value, `agents[${i}].agentId`, mode) ??
    rejectFake(tenantId.value, `agents[${i}].tenantId`, mode);
  if (fake) return fake;
  const guid = requireGuid(tenantId.value, `agents[${i}].tenantId`, mode);
  if (guid) return guid;
  return { ok: true, value: { agentId: agentId.value, tenantId: tenantId.value } };
}

function parseProtected(
  row: unknown,
  i: number,
  mode: RegistryLoadMode,
): { ok: true; value: ProtectedIdentity } | RegistryLoadResult {
  if (!isRecord(row)) return fail(`protectedIdentities[${i}] is not an object`);
  const unexpected = keysOk(row, PROTECTED_KEYS, `protectedIdentities[${i}]`);
  if (unexpected) return unexpected;
  const upn = exactString(row["upn"], `protectedIdentities[${i}].upn`);
  if (!upn.ok) return upn;
  const objectId = exactString(row["objectId"], `protectedIdentities[${i}].objectId`);
  if (!objectId.ok) return objectId;
  const tenantId = exactString(row["tenantId"], `protectedIdentities[${i}].tenantId`);
  if (!tenantId.ok) return tenantId;
  if (!UPN.test(upn.value)) return fail(`protectedIdentities[${i}].upn is not a UPN`);
  const fake =
    rejectFake(upn.value, `protectedIdentities[${i}].upn`, mode) ??
    rejectFake(objectId.value, `protectedIdentities[${i}].objectId`, mode) ??
    rejectFake(tenantId.value, `protectedIdentities[${i}].tenantId`, mode);
  if (fake) return fake;
  const guid =
    requireGuid(objectId.value, `protectedIdentities[${i}].objectId`, mode) ??
    requireGuid(tenantId.value, `protectedIdentities[${i}].tenantId`, mode);
  if (guid) return guid;
  return { ok: true, value: { upn: upn.value, objectId: objectId.value, tenantId: tenantId.value } };
}

function parseDevice(row: unknown, i: number, mode: RegistryLoadMode): { ok: true; value: TestDevice } | RegistryLoadResult {
  if (!isRecord(row)) return fail(`testDevices[${i}] is not an object`);
  const unexpected = keysOk(row, DEVICE_KEYS, `testDevices[${i}]`);
  if (unexpected) return unexpected;
  const managedDeviceId = exactString(row["managedDeviceId"], `testDevices[${i}].managedDeviceId`);
  if (!managedDeviceId.ok) return managedDeviceId;
  const deviceName = exactString(row["deviceName"], `testDevices[${i}].deviceName`);
  if (!deviceName.ok) return deviceName;
  const ownerObjectId = exactString(row["ownerObjectId"], `testDevices[${i}].ownerObjectId`);
  if (!ownerObjectId.ok) return ownerObjectId;
  const tenantId = exactString(row["tenantId"], `testDevices[${i}].tenantId`);
  if (!tenantId.ok) return tenantId;
  const fake =
    rejectFake(managedDeviceId.value, `testDevices[${i}].managedDeviceId`, mode) ??
    rejectFake(deviceName.value, `testDevices[${i}].deviceName`, mode) ??
    rejectFake(ownerObjectId.value, `testDevices[${i}].ownerObjectId`, mode) ??
    rejectFake(tenantId.value, `testDevices[${i}].tenantId`, mode);
  if (fake) return fake;
  const guid =
    requireGuid(managedDeviceId.value, `testDevices[${i}].managedDeviceId`, mode) ??
    requireGuid(ownerObjectId.value, `testDevices[${i}].ownerObjectId`, mode) ??
    requireGuid(tenantId.value, `testDevices[${i}].tenantId`, mode);
  if (guid) return guid;
  return {
    ok: true,
    value: {
      managedDeviceId: managedDeviceId.value,
      deviceName: deviceName.value,
      ownerObjectId: ownerObjectId.value,
      tenantId: tenantId.value,
    },
  };
}

function parseList<T>(
  raw: unknown,
  name: string,
  parse: (row: unknown, i: number) => { ok: true; value: T } | RegistryLoadResult,
): { ok: true; value: T[] } | RegistryLoadResult {
  if (!Array.isArray(raw)) return fail(`${name} must be an array`);
  const out: T[] = [];
  for (let i = 0; i < raw.length; i++) {
    const row = parse(raw[i], i);
    if (!("value" in row) || !row.ok) return row;
    out.push(row.value);
  }
  return { ok: true, value: out };
}

/**
 * Parse registry JSON. `test` allows FAKE- placeholders. `verified` refuses FAKE- values,
 * requires GUIDs for ids, and fails closed on missing or extra fields (D-070).
 */
export function loadRegistryData(raw: unknown, mode: RegistryLoadMode): RegistryLoadResult {
  if (mode !== "test" && mode !== "verified") return fail("unknown registry mode");
  if (!isRecord(raw)) return fail("registry is not an object");
  for (const k of Object.keys(raw)) {
    if (!ALLOWED_TOP.has(k)) return fail(`unexpected field ${k}`);
  }
  if (raw["verifiedAt"] !== undefined) {
    const at = exactString(raw["verifiedAt"], "verifiedAt");
    if (!at.ok) return at;
    if (mode === "verified" && !ISO.test(at.value)) return fail("verifiedAt is not UTC ISO-8601");
  }
  if (raw["source"] !== undefined) {
    const src = exactString(raw["source"], "source");
    if (!src.ok) return src;
    if (mode === "verified" && src.value !== "a-009") return fail("source must be a-009");
  } else if (mode === "verified") {
    return fail("source missing");
  }
  if (mode === "verified" && raw["verifiedAt"] === undefined) return fail("verifiedAt missing");

  const users = parseList(raw["users"], "users", (row, i) => parseUser(row, i, mode));
  if (!users.ok) return users;
  const agents = parseList(raw["agents"], "agents", (row, i) => parseAgent(row, i, mode));
  if (!agents.ok) return agents;
  const protectedIdentities = parseList(raw["protectedIdentities"], "protectedIdentities", (row, i) =>
    parseProtected(row, i, mode),
  );
  if (!protectedIdentities.ok) return protectedIdentities;
  const testDevices = parseList(raw["testDevices"], "testDevices", (row, i) => parseDevice(row, i, mode));
  if (!testDevices.ok) return testDevices;

  if (mode === "verified") {
    if (users.value.length < 1) return fail("verified registry has no users");
    if (agents.value.length < 1) return fail("verified registry has no agents");
    if (protectedIdentities.value.length < 1) return fail("verified registry has no protected identities");
    if (testDevices.value.length < 1) return fail("verified registry has no test devices");
    const userIds = new Set(users.value.map((u) => u.objectId));
    for (const p of protectedIdentities.value) {
      if (!userIds.has(p.objectId)) return fail("protected identity is not a registered user");
    }
    for (const d of testDevices.value) {
      if (!userIds.has(d.ownerObjectId)) return fail("test device owner is not a registered user");
    }
  }

  if (raw["ticketOwner"] !== undefined) {
    const owner = parseUser(raw["ticketOwner"], 0, mode);
    if (!("value" in owner) || !owner.ok) return fail(`ticketOwner: ${!owner.ok ? owner.reason : "invalid"}`);
    const match = users.value.some(
      (u) => u.upn === owner.value.upn && u.objectId === owner.value.objectId && u.tenantId === owner.value.tenantId,
    );
    if (!match) return fail("ticketOwner is not in users");
  }

  return {
    ok: true,
    data: {
      users: users.value,
      agents: agents.value,
      protectedIdentities: protectedIdentities.value,
      testDevices: testDevices.value,
    },
  };
}

export function registriesFromData(data: RegistryData): LoadedRegistries {
  return {
    data,
    users: userRegistry(data.users),
    agents: agentRegistry(data.agents),
    protectedIdentities: protectedIdentityRegistry(data.protectedIdentities),
    testDevices: testDeviceRegistry(data.testDevices),
  };
}

/**
 * Seed a verified registry from a caller-supplied env record (D-070). Does not read the process environment.
 * Missing or FAKE- values fail closed. Real ids stay in untracked local config.
 */
export function registryDataFromEnv(env: Readonly<Record<string, string | undefined>>): RegistryLoadResult {
  const tenantId = env["VANTAR_TENANT_ID"];
  const alexUpn = env["VANTAR_TEST_ALEX_UPN"];
  const alexOid = env["VANTAR_TEST_ALEX_OBJECT_ID"];
  const meganUpn = env["VANTAR_TEST_MEGAN_UPN"];
  const meganOid = env["VANTAR_TEST_MEGAN_OBJECT_ID"];
  const deviceId = env["VANTAR_TEST_DEVICE_MANAGED_ID"];
  const ownerOid = env["VANTAR_TEST_DEVICE_OWNER_OBJECT_ID"];
  const agentId = env["VANTAR_AGENT_ID"];
  const verifiedAt = env["VANTAR_REGISTRY_VERIFIED_AT"];
  const required: Array<[string, string | undefined]> = [
    ["VANTAR_TENANT_ID", tenantId],
    ["VANTAR_TEST_ALEX_UPN", alexUpn],
    ["VANTAR_TEST_ALEX_OBJECT_ID", alexOid],
    ["VANTAR_TEST_MEGAN_UPN", meganUpn],
    ["VANTAR_TEST_MEGAN_OBJECT_ID", meganOid],
    ["VANTAR_TEST_DEVICE_MANAGED_ID", deviceId],
    ["VANTAR_TEST_DEVICE_OWNER_OBJECT_ID", ownerOid],
    ["VANTAR_AGENT_ID", agentId],
    ["VANTAR_REGISTRY_VERIFIED_AT", verifiedAt],
  ];
  for (const [name, value] of required) {
    if (value === undefined || value.length < 1) return fail(`${name} missing`);
  }
  if (ownerOid !== alexOid) return fail("device owner must equal Alex object id");
  return loadRegistryData(
    {
      source: "a-009",
      verifiedAt,
      ticketOwner: { upn: alexUpn, objectId: alexOid, tenantId },
      users: [
        { upn: alexUpn, objectId: alexOid, tenantId },
        { upn: meganUpn, objectId: meganOid, tenantId },
      ],
      agents: [{ agentId, tenantId }],
      protectedIdentities: [{ upn: meganUpn, objectId: meganOid, tenantId }],
      testDevices: [
        {
          managedDeviceId: deviceId,
          deviceName: env["VANTAR_TEST_DEVICE_NAME"] ?? "ACME-LT-884",
          ownerObjectId: ownerOid,
          tenantId,
        },
      ],
    },
    "verified",
  );
}
