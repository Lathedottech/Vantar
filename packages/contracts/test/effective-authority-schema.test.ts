import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateEffectiveAuthority } from "../../../services/authority-engine/src/effective-authority.ts";
import { validateDefinition } from "../../../services/runtime-gateway/test/schema-check.ts";
const facts = (over: { protectedIdentity?: boolean; inScope?: boolean } = {}) => ({
  target: {
    isInTicketScope: over.inScope ?? true,
    isProtectedIdentity: over.protectedIdentity ?? false,
    isEligibleTestDevice: false,
    deviceOwnedByTicketOwner: false,
  },
  tool: { isApproved: true, integrityMatch: true, isQuarantined: false, isCanary: false },
  session: {},
  operationClass: "read",
});
const ctx = (id: string) => ({
  operation: "entra.user.get",
  capabilities: ["entra.user.read"],
  sessionCapabilities: ["ticket.read"],
  targetResource: { type: "user", id },
});
test("a real evaluator result with a non-empty effectiveNotJustified satisfies EffectiveAuthority", () => {
  const r = evaluateEffectiveAuthority(ctx("FAKE-megan@acme.example"), facts({ protectedIdentity: true }));
  assert.equal(r.valid, true);
  assert.equal(r.delta.effectiveNotJustified.length, 1);
  assert.deepEqual(validateDefinition("EffectiveAuthority", r), []);
});
test("a real justified evaluator result satisfies EffectiveAuthority", () => {
  const r = evaluateEffectiveAuthority(ctx("FAKE-alex@acme.example"), facts());
  assert.equal(r.valid, true);
  assert.deepEqual(validateDefinition("EffectiveAuthority", r), []);
});
test("a real invalid evaluator result (with reason) satisfies EffectiveAuthority", () => {
  for (const [c, f] of [[null, null], [{ ...ctx("FAKE-x"), operation: "nope" }, facts()]] as const) {
    const r = evaluateEffectiveAuthority(c, f);
    assert.equal(r.valid, false);
    assert.equal(typeof r.reason, "string");
    assert.deepEqual(validateDefinition("EffectiveAuthority", r), []);
  }
});
test("the old string form of effectiveNotJustified is rejected", () => {
  const r = evaluateEffectiveAuthority(ctx("FAKE-megan@acme.example"), facts({ protectedIdentity: true }));
  const bad = { ...r, delta: { ...r.delta, effectiveNotJustified: ["entra.user.get"] } };
  assert.notDeepEqual(validateDefinition("EffectiveAuthority", bad), []);
});