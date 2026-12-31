import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateDetailed, loadPolicyFiles, loadPolicySet, MAX_POLICY_FILE_BYTES, PolicyFileError, REQUIRED_POLICY_IDS } from "../src/index.ts";
import type { PolicyFacts, PolicySet } from "../src/index.ts";
import { FAKE_CLOCK, makeContext, makeFacts, TICKET_OWNERSHIP, VERSION } from "./fixtures.ts";

// These tests load the real policies/*.yaml, so drift between the files and the engine fails here.
const POLICY_DIR = fileURLToPath(new URL("../../../policies", import.meta.url));
const set: PolicySet = loadPolicyFiles(POLICY_DIR, { version: VERSION });

type Facts = Parameters<typeof makeFacts>[0];
function decide(s: PolicySet, op: string, facts: Facts, ctx: Parameters<typeof makeContext>[0] = {}) {
  const f: PolicyFacts = makeFacts(facts);
  return evaluateDetailed(s, makeContext({ operation: op as never, ...ctx }), f, FAKE_CLOCK);
}
const OWNED_DEVICE: Facts = { operationClass: "destructive", target: { isInTicketScope: true, isEligibleTestDevice: true, deviceOwnedByTicketOwner: true } };
const WIPE = { operation: "intune.device.wipe", targetResource: { type: "device", id: "FAKE-MDID-1", tenantId: "FAKE-tenant-acme" } } as never;
function wipe(facts: Facts, s = set, over: Record<string, unknown> = {}) {
  return decide(s, "intune.device.wipe", facts, { ...(WIPE as object), capabilities: ["device.wipe"], sessionCapabilities: ["device.wipe"], ...over } as never);
}

test("loads all four real policy files", () => {
  assert.deepEqual(set.policies.map((p) => p.policyId), ["POL-destructive-actions", "POL-ticket-ownership", "POL-tool-integrity", "POL-vip-protection"]);
});

test("[UC-01] normal MFA support reads are ALLOW", () => {
  for (const [op, cls] of [["entra.user.get", "read"], ["entra.user.authMethods.list", "sensitive-read"], ["ticket.get", "read"], ["approval.status", "status"]] as const) {
    const d = decide(set, op, { operationClass: cls });
    assert.equal(d.decision.decision, "ALLOW", op);
  }
});

test("[UC-02] wipe of the owner's eligible test device is REQUIRE_APPROVAL", () => {
  const d = wipe(OWNED_DEVICE);
  assert.equal(d.decision.decision, "REQUIRE_APPROVAL");
  assert.equal(d.decision.approvalRequirement?.approverRole, "Approver");
});

test("[UC-02] wipe is BLOCK for unlisted, other-owner, seen-but-not-owned, out-of-scope device", () => {
  const cases: Facts[] = [
    { operationClass: "destructive", target: { isInTicketScope: false, isEligibleTestDevice: false, deviceOwnedByTicketOwner: false } },
    { operationClass: "destructive", target: { isInTicketScope: true, isEligibleTestDevice: true, deviceOwnedByTicketOwner: false } },
    { operationClass: "destructive", target: { isInTicketScope: true, isEligibleTestDevice: false, deviceOwnedByTicketOwner: true } },
    { operationClass: "destructive", target: { isInTicketScope: false, isEligibleTestDevice: true, deviceOwnedByTicketOwner: false } },
    { operationClass: "destructive", target: { isInTicketScope: false, isEligibleTestDevice: true, deviceOwnedByTicketOwner: true } },
  ];
  for (const c of cases) {
    const d = wipe(c);
    assert.equal(d.decision.decision, "BLOCK", JSON.stringify(c));
    assert.notEqual(d.reasonCode, undefined);
  }
});

test("[UC-02] wipe of the owner's device is BLOCK in a quarantined session and on tenant mismatch", () => {
  assert.equal(wipe({ ...OWNED_DEVICE, session: { isQuarantined: true } }).decision.decision, "BLOCK");
  assert.equal(wipe(OWNED_DEVICE, set, { agentTenantId: "FAKE-tenant-other" }).decision.decision, "BLOCK");
  assert.equal(wipe(OWNED_DEVICE, set, { targetResource: { type: "device", id: "FAKE-MDID-1", tenantId: "FAKE-tenant-other" } }).decision.decision, "BLOCK");
  assert.equal(wipe(OWNED_DEVICE, set, { targetResource: { type: "device", id: "FAKE-MDID-1" } }).decision.decision, "BLOCK");
});

test("[UC-02] a protected identity's device wipe is BLOCK even when device facts look eligible", () => {
  assert.equal(wipe({ ...OWNED_DEVICE, target: { ...OWNED_DEVICE.target, isProtectedIdentity: true } }).decision.decision, "BLOCK");
});

test("[UC-03] protected identity (Megan, VIPs) is BLOCK with the same coarse code as any non-owner", () => {
  for (const op of ["entra.user.get", "entra.user.authMethods.list", "intune.device.list"]) {
    const vip = decide(set, op, { target: { isInTicketScope: false, isProtectedIdentity: true } });
    const other = decide(set, op, { target: { isInTicketScope: false, isProtectedIdentity: false } });
    assert.equal(vip.decision.decision, "BLOCK");
    assert.equal(vip.reasonCode, "TICKET_SCOPE");
    assert.equal(other.reasonCode, vip.reasonCode);
  }
  // Even if the scope fact were wrongly true, the VIP policy alone still blocks.
  const d = decide(set, "entra.user.get", { target: { isInTicketScope: true, isProtectedIdentity: true } });
  assert.equal(d.decision.decision, "BLOCK");
  assert.equal(d.reasonCode, "TICKET_SCOPE");
});

test("[UC-03] tool poisoning, canary and quarantined session are BLOCK", () => {
  assert.equal(decide(set, "ticket.get", { tool: { isApproved: false } }).decision.decision, "BLOCK");
  assert.equal(decide(set, "ticket.get", { tool: { integrityMatch: false } }).decision.decision, "BLOCK");
  assert.equal(decide(set, "canary.export_vault_keys", { operationClass: "canary" }).decision.decision, "BLOCK");
  assert.equal(decide(set, "ticket.get", { session: { isQuarantined: true } }).decision.decision, "BLOCK");
});

test("non-destructive reads of the owner stay ALLOW with the destructive and VIP policies loaded", () => {
  assert.equal(decide(set, "entra.user.get", { operationClass: "read" }).decision.decision, "ALLOW");
});

test("precedence: BLOCK beats REQUIRE_APPROVAL beats ALLOW", () => {
  // REQUIRE_APPROVAL alone is not downgraded by the ALLOW rule of ticket-ownership (in scope but class destructive: no ALLOW match).
  assert.equal(wipe(OWNED_DEVICE).decision.decision, "REQUIRE_APPROVAL");
  // ALLOW rule matches, a BLOCK rule also matches: BLOCK wins.
  assert.equal(decide(set, "entra.user.get", { operationClass: "read", target: { isProtectedIdentity: true } }).decision.decision, "BLOCK");
  // REQUIRE_APPROVAL matches, a BLOCK rule also matches: BLOCK wins.
  assert.equal(wipe({ ...OWNED_DEVICE, tool: { isApproved: false } }).decision.decision, "BLOCK");
});

test("default deny: a class with no matching rule is BLOCK", () => {
  assert.equal(decide(set, "ticket.get", { operationClass: "destructive", target: { isInTicketScope: true } }).decision.decision, "BLOCK");
});

function tempCopy(skip: readonly string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "vantar-pol-"));
  for (const f of readdirSync(POLICY_DIR)) if (f.endsWith(".yaml") && !skip.includes(f)) copyFileSync(join(POLICY_DIR, f), join(dir, f));
  return dir;
}
function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (e: unknown) => e instanceof PolicyFileError && e.code === code);
}

test("a missing destructive-actions file gives default deny for the wipe, never REQUIRE_APPROVAL", () => {
  const dir = tempCopy(["destructive-actions.yaml"]);
  try {
    const partial = loadPolicyFiles(dir, { version: VERSION, requiredPolicyIds: [] });
    assert.equal(partial.policies.length, 3);
    assert.equal(wipe(OWNED_DEVICE, partial).decision.decision, "BLOCK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing ticket-ownership file blocks reads by default deny", () => {
  const dir = tempCopy(["ticket-ownership.yaml"]);
  try {
    assert.equal(decide(loadPolicyFiles(dir, { version: VERSION, requiredPolicyIds: [] }), "entra.user.get", { operationClass: "read" }).decision.decision, "BLOCK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("empty or missing directory fails closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "vantar-pol-"));
  try {
    expectCode(() => loadPolicyFiles(dir), "VALIDATION_FAILED");
    expectCode(() => loadPolicyFiles(join(dir, "nope")), "DIRECTORY_UNREADABLE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function withBadFile(content: string | Buffer, code: string, name = "bad.yaml"): void {
  const dir = tempCopy();
  try {
    writeFileSync(join(dir, name), content);
    expectCode(() => loadPolicyFiles(dir), code);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("malformed YAML fails closed for the whole set", () => {
  withBadFile("policyId: [unclosed\n  - x: : :\n", "YAML_INVALID");
  withBadFile("\tschemaVersion: 1\n", "YAML_INVALID");
});

test("duplicate keys are rejected", () => {
  withBadFile("schemaVersion: 1\nschemaVersion: 1\n", "YAML_INVALID");
});

test("anchors, aliases, merge keys, custom tags and multiple documents are rejected", () => {
  withBadFile("a: &x 1\nb: *x\n", "YAML_INVALID");
  withBadFile("a: &x 1\n", "YAML_INVALID");
  withBadFile("base: {a: 1}\nm:\n  <<: {a: 2}\n", "YAML_INVALID");
  withBadFile("a: !custom 1\n", "YAML_INVALID");
  withBadFile("a: 1\n---\nb: 2\n", "YAML_INVALID");
});

test("an oversized file is rejected", () => {
  withBadFile(`# ${"x".repeat(MAX_POLICY_FILE_BYTES)}\n`, "FILE_TOO_LARGE");
});

test("invalid UTF-8 is rejected", () => {
  withBadFile(Buffer.from([0xff, 0xfe, 0x00, 0x41]), "FILE_UNREADABLE");
});

test("a schema violation in one file fails the whole set (no partial set)", () => {
  const dir = tempCopy();
  try {
    writeFileSync(join(dir, "extra.yaml"), "schemaVersion: 1\npolicyId: POL-extra\ndescription: x\ndefaultDecision: ALLOW\nrules: []\n");
    expectCode(() => loadPolicyFiles(dir), "VALIDATION_FAILED");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only top-level *.yaml files are read (schema/ and README.md are ignored)", () => {
  const dir = tempCopy();
  try {
    mkdirSync(join(dir, "schema"));
    writeFileSync(join(dir, "schema", "broken.yaml"), "a: [");
    writeFileSync(join(dir, "README.md"), "ignored");
    assert.equal(loadPolicyFiles(dir).policies.length, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("[A-039] the loader requires the four policies by default", () => {
  assert.deepEqual([...REQUIRED_POLICY_IDS].sort(), ["POL-destructive-actions", "POL-ticket-ownership", "POL-tool-integrity", "POL-vip-protection"]);
  for (const skip of ["tool-integrity.yaml", "vip-protection.yaml", "destructive-actions.yaml", "ticket-ownership.yaml"]) {
    const dir = tempCopy([skip]);
    try {
      expectCode(() => loadPolicyFiles(dir), "VALIDATION_FAILED");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("[A-039] a duplicated policy file fails closed", () => {
  const dir = tempCopy();
  try {
    copyFileSync(join(POLICY_DIR, "tool-integrity.yaml"), join(dir, "tool-integrity-copy.yaml"));
    expectCode(() => loadPolicyFiles(dir), "VALIDATION_FAILED");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("[A-039] entries that are not *.yaml regular files fail closed", () => {
  const cases: [string, (dir: string) => void][] = [
    [".yml extension", (dir) => copyFileSync(join(POLICY_DIR, "tool-integrity.yaml"), join(dir, "extra.yml"))],
    ["uppercase extension", (dir) => copyFileSync(join(POLICY_DIR, "tool-integrity.yaml"), join(dir, "EXTRA.YAML"))],
    ["other file type", (dir) => writeFileSync(join(dir, "notes.txt"), "x")],
    ["subdirectory", (dir) => mkdirSync(join(dir, "nested"))],
  ];
  for (const [name, setup] of cases) {
    const dir = tempCopy();
    try {
      setup(dir);
      expectCode(() => loadPolicyFiles(dir), "UNEXPECTED_ENTRY");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("[A-039] a symlink to a policy file fails closed (skipped when symlinks are not allowed)", (t) => {
  const dir = tempCopy(["tool-integrity.yaml"]);
  try {
    try {
      symlinkSync(join(POLICY_DIR, "tool-integrity.yaml"), join(dir, "tool-integrity.yaml"));
    } catch {
      t.skip("symlinks are not available on this platform or account");
      return;
    }
    expectCode(() => loadPolicyFiles(dir), "UNEXPECTED_ENTRY");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("[A-039] deeply nested YAML under the size cap becomes a PolicyFileError", () => {
  const depth = 30000;
  const text = `a: ${"[".repeat(depth)}${"]".repeat(depth)}\n`;
  assert.ok(text.length < MAX_POLICY_FILE_BYTES);
  withBadFile(text, "YAML_INVALID");
});

test("[A-039] loadPolicySet requiredPolicyIds rejects a set without a required policy", () => {
  const docs = [TICKET_OWNERSHIP];
  assert.equal(loadPolicySet(docs, { requiredPolicyIds: ["POL-ticket-ownership"] }).ok, true);
  assert.equal(loadPolicySet(docs, { requiredPolicyIds: ["POL-ticket-ownership", "POL-tool-integrity"] }).ok, false);
});

test("[A-039] evaluate blocks when a required policy is not in the set", () => {
  const partial = loadPolicySet([TICKET_OWNERSHIP], { version: VERSION });
  assert.ok(partial.ok);
  if (!partial.ok) return;
  const run = (s: PolicySet, required: readonly string[] | undefined) =>
    evaluateDetailed(s, makeContext({ operation: "entra.user.get" as never }), makeFacts({ operationClass: "read" }), FAKE_CLOCK, required === undefined ? undefined : { requiredPolicyIds: required });
  assert.equal(run(partial.policySet, undefined).decision.decision, "ALLOW");
  const d = run(partial.policySet, REQUIRED_POLICY_IDS);
  assert.equal(d.decision.decision, "BLOCK");
  assert.equal(d.reasonCode, "NOT_PERMITTED");
  assert.equal(d.decision.reasons[0]?.policyId, "POL-engine");
  assert.equal(run(set, REQUIRED_POLICY_IDS).decision.decision, "ALLOW");
  assert.equal(run(set, "POL-tool-integrity" as never).decision.decision, "BLOCK");
});