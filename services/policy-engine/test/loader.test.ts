import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_VERSION, loadPolicySet } from "../src/index.ts";
import { ALL_POLICIES, DESTRUCTIVE_ACTIONS, TICKET_OWNERSHIP, TOOL_INTEGRITY, VIP_PROTECTION } from "./fixtures.ts";

type Doc = Record<string, any>;
const clone = (d: unknown): Doc => structuredClone(d) as Doc;

test("[A-016] all four policy documents load", () => {
  const r = loadPolicySet(ALL_POLICIES, { version: "policy-FAKE-1" });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.policySet.version, "policy-FAKE-1");
    assert.deepEqual(r.policySet.policies.map((p) => p.policyId), [
      "POL-destructive-actions", "POL-ticket-ownership", "POL-tool-integrity", "POL-vip-protection",
    ]);
    assert.equal(Object.isFrozen(r.policySet), true);
  }
});

test("[A-016] defaults are applied and the loaded set does not alias the input", () => {
  const input = clone(TICKET_OWNERSHIP);
  const r = loadPolicySet([input]);
  assert.equal(r.ok && r.policySet.version, DEFAULT_VERSION);
  input.rules[0].message = "changed after load";
  assert.equal(r.ok && r.policySet.policies[0]?.rules[0]?.decision === "BLOCK" && r.policySet.policies[0].rules[0].message, "The target is outside the ticket scope.");
});

const invalidDocs: [string, (d: Doc) => void][] = [
  ["extra top-level field", (d) => { d.extra = 1; }],
  ["missing description", (d) => { delete d.description; }],
  ["schemaVersion 2", (d) => { d.schemaVersion = 2; }],
  ["defaultDecision ALLOW", (d) => { d.defaultDecision = "ALLOW"; }],
  ["policyId without POL- prefix", (d) => { d.policyId = "ticket-ownership"; }],
  ["policyId uppercase", (d) => { d.policyId = "POL-Ticket"; }],
  ["empty description", (d) => { d.description = ""; }],
  ["no rules", (d) => { d.rules = []; }],
  ["rules not an array", (d) => { d.rules = {}; }],
  ["51 rules", (d) => { d.rules = Array.from({ length: 51 }, (_, i) => ({ ...d.rules[0], ruleId: `R-x${i}` })); }],
  ["rule not an object", (d) => { d.rules = ["x"]; }],
  ["rule extra field", (d) => { d.rules[0].extra = true; }],
  ["rule id bad pattern", (d) => { d.rules[0].ruleId = "block"; }],
  ["rule bad decision", (d) => { d.rules[0].decision = "DENY"; }],
  ["rule description empty", (d) => { d.rules[0].description = ""; }],
  ["rule message empty", (d) => { d.rules[0].message = ""; }],
  ["when not an object", (d) => { d.rules[0].when = []; }],
  ["when extra field", (d) => { d.rules[0].when.any = []; }],
  ["when.all empty", (d) => { d.rules[0].when.all = []; }],
  ["when.all 11 conditions", (d) => { d.rules[0].when.all = Array.from({ length: 11 }, () => d.rules[1].when.all[0]); }],
  ["condition not an object", (d) => { d.rules[0].when.all = ["x"]; }],
  ["condition extra field", (d) => { d.rules[0].when.all[0].extra = 1; }],
  ["condition missing value", (d) => { delete d.rules[0].when.all[0].value; }],
  ["unknown field path", (d) => { d.rules[0].when.all[0].field = "facts.target.isAdmin"; }],
  ["inherited field path name", (d) => { d.rules[0].when.all[0].field = "constructor"; }],
  ["unknown operator", (d) => { d.rules[0].when.all[0].op = "matches"; }],
  ["boolean field with string value", (d) => { d.rules[0].when.all[0].value = "false"; }],
  ["boolean field with in", (d) => { d.rules[0].when.all[0].op = "in"; d.rules[0].when.all[0].value = ["x"]; }],
  ["in with scalar", (d) => { d.rules[1].when.all[1].value = "read"; }],
  ["string field with contains", (d) => { d.rules[1].when.all[1].op = "contains"; d.rules[1].when.all[1].value = "read"; }],
  ["array field with eq", (d) => { d.rules[1].when.all[1].field = "context.capabilities"; d.rules[1].when.all[1].op = "eq"; d.rules[1].when.all[1].value = "x"; }],
  ["array field with contains and array value", (d) => { d.rules[1].when.all[1].field = "context.capabilities"; d.rules[1].when.all[1].op = "contains"; }],
  ["value number", (d) => { d.rules[0].when.all[0].value = 1; }],
  ["value empty array", (d) => { d.rules[1].when.all[1].value = []; }],
  ["value array of 21", (d) => { d.rules[1].when.all[1].value = Array.from({ length: 21 }, () => "x"); }],
  ["value array with number", (d) => { d.rules[1].when.all[1].value = ["read", 1]; }],
  ["value string too long", (d) => { d.rules[1].when.all[1].value = ["x".repeat(129)]; }],
  ["BLOCK without reasonCode", (d) => { delete d.rules[0].reasonCode; }],
  ["BLOCK with unknown reasonCode", (d) => { d.rules[0].reasonCode = "OTHER"; }],
  ["BLOCK without message", (d) => { delete d.rules[0].message; }],
  ["BLOCK with approval", (d) => { d.rules[0].approval = { approverRole: "Approver" }; }],
  ["ALLOW with reasonCode", (d) => { d.rules[1].reasonCode = "TICKET_SCOPE"; }],
  ["ALLOW with signal", (d) => { d.rules[1].signal = "CANARY"; }],
  ["ALLOW with message too long", (d) => { d.rules[1].message = "x".repeat(501); }],
];
for (const [name, mutate] of invalidDocs) {
  test(`[A-016] rejects: ${name}`, () => {
    const d = clone(TICKET_OWNERSHIP);
    mutate(d);
    const r = loadPolicySet([d]);
    assert.equal(r.ok, false);
    if (!r.ok) assert.ok(r.errors.length > 0);
  });
}

const invalidApproval: [string, (d: Doc) => void][] = [
  ["missing approval", (d) => { delete d.rules[2].approval; }],
  ["approval not an object", (d) => { d.rules[2].approval = "Approver"; }],
  ["approval wrong role", (d) => { d.rules[2].approval.approverRole = "Admin"; }],
  ["approval extra field", (d) => { d.rules[2].approval.extra = 1; }],
  ["expiry below 30", (d) => { d.rules[2].approval.expiresInSeconds = 29; }],
  ["expiry above 86400", (d) => { d.rules[2].approval.expiresInSeconds = 86401; }],
  ["expiry fractional", (d) => { d.rules[2].approval.expiresInSeconds = 60.5; }],
  ["REQUIRE_APPROVAL without message", (d) => { delete d.rules[2].message; }],
  ["REQUIRE_APPROVAL with reasonCode", (d) => { d.rules[2].reasonCode = "NOT_PERMITTED"; }],
  ["REQUIRE_APPROVAL with quarantine", (d) => { d.rules[2].quarantine = { scope: "TOOL" }; }],
];
for (const [name, mutate] of invalidApproval) {
  test(`[A-016] rejects: ${name}`, () => {
    const d = clone(DESTRUCTIVE_ACTIONS);
    mutate(d);
    assert.equal(loadPolicySet([d]).ok, false);
  });
}

const invalidQuarantine: [string, (d: Doc) => void][] = [
  ["quarantine bad scope", (d) => { d.rules[1].quarantine = { scope: "ALL" }; }],
  ["quarantine extra field", (d) => { d.rules[1].quarantine = { scope: "TOOL", x: 1 }; }],
  ["quarantine not an object", (d) => { d.rules[1].quarantine = "TOOL"; }],
  ["signal not CANARY", (d) => { d.rules[3].signal = "OTHER"; }],
];
for (const [name, mutate] of invalidQuarantine) {
  test(`[A-016] rejects: ${name}`, () => {
    const d = clone(TOOL_INTEGRITY);
    mutate(d);
    assert.equal(loadPolicySet([d]).ok, false);
  });
}

test("[A-016] rejects bad top-level input and options", () => {
  const cases: [string, unknown, object?][] = [
    ["not an array", TICKET_OWNERSHIP],
    ["null", null],
    ["empty array", []],
    ["array element is null", [null]],
    ["array element is an array", [[]]],
    ["class instance", [new (class X { policyId = "POL-x"; })()]],
    ["duplicate policyId", [TICKET_OWNERSHIP, TICKET_OWNERSHIP]],
    ["duplicate ruleId across files", [TICKET_OWNERSHIP, { ...clone(VIP_PROTECTION), rules: [{ ...clone(VIP_PROTECTION).rules[0], ruleId: "R-block-out-of-scope" }] }]],
    ["bad version", [TICKET_OWNERSHIP], { version: "bad version!" }],
    ["bad expiry", [TICKET_OWNERSHIP], { approvalExpiresInSeconds: 5 }],
  ];
  for (const [name, docs, opts] of cases) assert.equal(loadPolicySet(docs, opts).ok, false, name);
});

test("[A-016] a document with a throwing getter fails the load instead of throwing", () => {
  const d = clone(TICKET_OWNERSHIP);
  Object.defineProperty(d, "description", { enumerable: true, get() { throw new Error("boom"); } });
  const r = loadPolicySet([d]);
  assert.equal(r.ok, false);
});

test("[A-016] a rule with a symbol key is rejected", () => {
  const d = clone(TICKET_OWNERSHIP);
  (d.rules[0] as any)[Symbol("x")] = 1;
  assert.equal(loadPolicySet([d]).ok, false);
});

test("[A-016] null-prototype documents are accepted", () => {
  const d = Object.assign(Object.create(null), clone(TICKET_OWNERSHIP));
  assert.equal(loadPolicySet([d]).ok, true);
});
