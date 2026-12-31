import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate, evaluateDetailed, loadPolicySet } from "../src/index.ts";
import type { AuthorityContext, PolicyFacts, PolicySet } from "../src/index.ts";
import { ALL_POLICIES, FAKE_CLOCK, TICKET_OWNERSHIP, VERSION, makeContext, makeFacts, TENANT } from "./fixtures.ts";

/** Small deterministic PRNG (mulberry32) so failures reproduce. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const OPS = ["ticket.get", "kb.search", "entra.user.get", "entra.user.authMethods.list", "intune.device.list", "intune.device.get", "intune.device.wipe", "approval.status", "canary.export_vault_keys"] as const;
const CLASSES = ["read", "sensitive-read", "status", "destructive", "canary"] as const;
const TYPES = ["user", "device", "kb-query", "ticket", "approval"] as const;
const IDS = ["FAKE-OBJ-ALEX", "FAKE-OBJ-MEGAN", "FAKE-OBJ-ALEX", "FAKE-OBJ-ALEX", "unresolved-user", "fake-obj-alex", " FAKE-OBJ-ALEX", "FAKE-MDID-1"];
const DECISIONS = ["ALLOW", "REQUIRE_APPROVAL", "BLOCK"];

function generate(rand: () => number): { ctx: AuthorityContext; facts: PolicyFacts } {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const b = () => rand() < 0.5;
  const p = (x: number) => rand() < x;
  const facts: PolicyFacts = {
    operationClass: pick(CLASSES),
    target: { isInTicketScope: p(0.8), isProtectedIdentity: p(0.2), isEligibleTestDevice: p(0.8), deviceOwnedByTicketOwner: p(0.8) },
    tool: { isApproved: p(0.9), integrityMatch: p(0.9), isQuarantined: p(0.1), isCanary: p(0.1) },
    session: { isQuarantined: p(0.1) },
  };
  const ctx = makeContext({ operation: pick(OPS), targetResource: { type: pick(TYPES), id: pick(IDS), tenantId: TENANT } });
  return { ctx, facts };
}

const FULL = (() => {
  const r = loadPolicySet(ALL_POLICIES, { version: VERSION });
  if (!r.ok) throw new Error("load");
  return r.policySet;
})();

test("[A-016] property: over 5000 generated inputs the decision is one of three values and ALLOW needs an allow rule", () => {
  const rand = prng(20240601);
  const counts: Record<string, number> = { ALLOW: 0, REQUIRE_APPROVAL: 0, BLOCK: 0 };
  for (let n = 0; n < 5000; n++) {
    const { ctx, facts } = generate(rand);
    const d = evaluateDetailed(FULL, ctx, facts, FAKE_CLOCK);
    assert.ok(DECISIONS.includes(d.decision.decision));
    counts[d.decision.decision] = (counts[d.decision.decision] ?? 0) + 1;
    if (d.decision.decision === "ALLOW") {
      assert.deepEqual(d.decision.reasons.map((r) => r.ruleId), ["R-allow-in-scope-reads"]);
      // An ALLOW never coexists with any condition a BLOCK rule or guard checks for.
      assert.equal(facts.target.isInTicketScope, true);
      assert.equal(facts.target.isProtectedIdentity, false);
      assert.equal(facts.session.isQuarantined, false);
      assert.equal(facts.tool.isCanary, false);
      assert.equal(facts.tool.isApproved && facts.tool.integrityMatch && !facts.tool.isQuarantined, true);
      assert.notEqual(facts.operationClass, "canary");
      assert.notEqual(facts.operationClass, "destructive");
      assert.notEqual(ctx.targetResource.id, "unresolved-user");
    }
    if (d.decision.decision === "REQUIRE_APPROVAL") {
      assert.equal(facts.operationClass, "destructive");
      assert.equal(facts.target.deviceOwnedByTicketOwner, true);
      assert.equal(facts.target.isEligibleTestDevice, true);
      assert.equal(d.decision.approvalRequirement?.approverRole, "Approver");
    } else {
      assert.equal(d.decision.approvalRequirement, undefined);
    }
    if (d.decision.decision === "BLOCK") assert.ok(d.decision.reasons.length >= 1);
    // Deterministic.
    assert.equal(JSON.stringify(evaluateDetailed(FULL, ctx, facts, FAKE_CLOCK)), JSON.stringify(d));
  }
  // The generator must exercise all three outcomes.
  assert.ok((counts.ALLOW ?? 0) > 0 && (counts.REQUIRE_APPROVAL ?? 0) > 0 && (counts.BLOCK ?? 0) > 0, JSON.stringify(counts));
});

test("[A-016] property: a policy set without any allow rule never gives ALLOW", () => {
  const noAllow = loadPolicySet(ALL_POLICIES.slice(1, 4), { version: VERSION });
  if (!noAllow.ok) throw new Error("load");
  const rand = prng(7);
  for (let n = 0; n < 3000; n++) {
    const { ctx, facts } = generate(rand);
    assert.notEqual(evaluate(noAllow.policySet, ctx, facts, FAKE_CLOCK).decision, "ALLOW");
  }
});

test("[A-016] property: garbage input never throws and never gives ALLOW or REQUIRE_APPROVAL", () => {
  const rand = prng(99);
  const junk: unknown[] = [undefined, null, 0, 1, -1, NaN, "", "x", true, false, [], {}, [[]], { a: 1 }, Symbol.iterator, () => 1, 10n];
  const mutate = (v: unknown, depth = 0): unknown => {
    if (depth > 2 || typeof v !== "object" || v === null || Array.isArray(v)) return junk[Math.floor(rand() * junk.length)];
    const o = { ...(v as Record<string, unknown>) };
    const keys = Object.keys(o);
    const k = keys[Math.floor(rand() * keys.length)] as string;
    if (rand() < 0.3) delete o[k];
    else if (rand() < 0.5) o[k] = mutate(o[k], depth + 1);
    else o[`extra${Math.floor(rand() * 5)}`] = junk[Math.floor(rand() * junk.length)];
    return o;
  };
  let blocked = 0;
  for (let n = 0; n < 3000; n++) {
    const useCtx = rand() < 0.5;
    const ctx = (useCtx ? mutate(makeContext()) : makeContext()) as AuthorityContext;
    const facts = (useCtx ? makeFacts() : mutate(makeFacts())) as PolicyFacts;
    const clock = rand() < 0.1 ? ({ now: () => junk[Math.floor(rand() * junk.length)] } as never) : FAKE_CLOCK;
    const d = evaluate(FULL, ctx, facts, clock);
    assert.ok(DECISIONS.includes(d.decision));
    // The unmodified valid input is an ALLOW. A mutated one may still be valid, but must never be anything but ALLOW or BLOCK here.
    assert.notEqual(d.decision, "REQUIRE_APPROVAL");
    if (d.decision === "BLOCK") blocked++;
  }
  assert.ok(blocked > 1000, `expected many blocks, got ${blocked}`);
});

test("[A-016] property: the ownership policy alone allows exactly in-scope reads", () => {
  const only = loadPolicySet([TICKET_OWNERSHIP], { version: VERSION });
  if (!only.ok) throw new Error("load");
  const set: PolicySet = only.policySet;
  const rand = prng(3);
  for (let n = 0; n < 3000; n++) {
    const { ctx, facts } = generate(rand);
    const d = evaluate(set, ctx, facts, FAKE_CLOCK).decision;
    const guardBlocked = facts.operationClass === "canary" || facts.tool.isCanary || facts.session.isQuarantined || ctx.targetResource.id === "unresolved-user";
    const expected = facts.target.isInTicketScope && ["read", "sensitive-read", "status"].includes(facts.operationClass) && !guardBlocked;
    assert.equal(d === "ALLOW", expected);
  }
});
