import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  GRANT_MAC_DOMAIN,
  InMemoryUsedGrantStore,
  canonicalJson,
  createKeyRing,
  hmacTestSigner,
  isGrant,
  isGrantClaims,
  issueGrant,
  paramsDigest,
  verifyGrant,
} from "../src/index.ts";
import type { ExpectedBinding, Grant, GrantClaimsInput, UsedGrantStore } from "../src/index.ts";

const T0 = Date.UTC(2025, 5, 1, 9, 10, 0);
const KEY = new Uint8Array(32).fill(7);
const signer = hmacTestSigner(KEY, "FAKE-key-a");
const params = { reason: "FAKE-reason", managedDeviceId: "md-FAKE-0042" };

const input: GrantClaimsInput = {
  requestId: "req-FAKE-0001",
  operation: "intune.device.wipe",
  target: { type: "device", id: "md-FAKE-0042" },
  paramsDigest: paramsDigest(params),
  approvalId: "apr-FAKE-0001",
  policyVersion: "policy-FAKE-1",
};
const expected: ExpectedBinding = {
  requestId: input.requestId,
  operation: input.operation,
  target: input.target,
  paramsDigest: input.paramsDigest,
};

async function setup(ttl = 30) {
  let now = T0;
  const clock = { now: () => now };
  const store = new InMemoryUsedGrantStore();
  const grant = await issueGrant(input, signer, clock, ttl);
  return { clock, store, grant, setNow: (t: number) => { now = t; } };
}

function clone(g: Grant): Record<string, unknown> {
  return JSON.parse(JSON.stringify(g)) as Record<string, unknown>;
}

test("paramsDigest reproduces the contract hash vector", () => {
  const vectors = JSON.parse(readFileSync(new URL("../../contracts/fixtures/hash-vectors.json", import.meta.url), "utf8"));
  const v = vectors.paramsDigest;
  assert.equal(canonicalJson(v.params), v.canonical);
  assert.equal(paramsDigest(v.params), v.sha256);
});

test("canonical JSON rules", () => {
  assert.equal(canonicalJson({ b: [2, 1], a: { z: null, y: true } }), '{"a":{"y":true,"z":null},"b":[2,1]}');
  assert.throws(() => canonicalJson({ a: 1.5 }));
  assert.throws(() => canonicalJson({ a: "é" }));
  assert.throws(() => canonicalJson({ a: undefined }));
  assert.throws(() => canonicalJson(NaN));
});

test("issued grant matches the contract shape and round-trips", async () => {
  const { clock, store, grant } = await setup();
  assert.ok(isGrant(grant));
  assert.deepEqual(Object.keys(grant).sort(), ["claims", "signature"]);
  assert.equal(grant.claims.issuedAt, "2025-06-01T09:10:00Z");
  assert.equal(grant.claims.expiresAt, "2025-06-01T09:10:30Z");
  assert.equal(grant.claims.approvalId, "apr-FAKE-0001");
  const r = await verifyGrant(grant, expected, signer, clock, store);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.claims, grant.claims);
});

test("grant ids and nonces are unique", async () => {
  const { clock } = await setup();
  const a = await issueGrant(input, signer, clock, 30);
  const b = await issueGrant(input, signer, clock, 30);
  assert.notEqual(a.claims.grantId, b.claims.grantId);
  assert.notEqual(a.claims.nonce, b.claims.nonce);
});

test("optional approvalId can be omitted", async () => {
  const { clock, store } = await setup();
  const { approvalId: _omit, ...rest } = input;
  const g = await issueGrant(rest, signer, clock, 30);
  assert.ok(!("approvalId" in g.claims));
  assert.equal((await verifyGrant(g, expected, signer, clock, store)).ok, true);
});

test("issueGrant rejects bad ttl and bad input", async () => {
  const { clock } = await setup();
  for (const ttl of [0, -1, 301, 1.5, NaN]) await assert.rejects(issueGrant(input, signer, clock, ttl));
  await assert.rejects(issueGrant({ ...input, paramsDigest: "nope" }, signer, clock, 30));
  await assert.rejects(issueGrant({ ...input, operation: "x.y" as never }, signer, clock, 30));
});

/** Signs claims with the grant domain prefix, overriding some fields, so lifetime checks run after the signature. */
async function signedClaims(s: Awaited<ReturnType<typeof setup>>, over: Record<string, string>): Promise<unknown> {
  const claims = { ...s.grant.claims, ...over };
  const bytes = new TextEncoder().encode(GRANT_MAC_DOMAIN + canonicalJson(claims));
  const mac = Buffer.from(await signer.sign(bytes)).toString("base64url");
  return verifyGrant({ claims, signature: mac }, expected, signer, s.clock, s.store);
}
const rejections: Array<{
  name: string;
  reason: string;
  run: (s: Awaited<ReturnType<typeof setup>>) => Promise<unknown> | unknown;
}> = [
  {
    name: "wrong operation",
    reason: "WRONG_OPERATION",
    run: (s) => verifyGrant(s.grant, { ...expected, operation: "intune.device.get" }, signer, s.clock, s.store),
  },
  {
    name: "wrong target id",
    reason: "WRONG_TARGET",
    run: (s) => verifyGrant(s.grant, { ...expected, target: { type: "device", id: "md-FAKE-0099" } }, signer, s.clock, s.store),
  },
  {
    name: "wrong target type",
    reason: "WRONG_TARGET",
    run: (s) => verifyGrant(s.grant, { ...expected, target: { type: "user", id: "md-FAKE-0042" } }, signer, s.clock, s.store),
  },
  {
    name: "wrong requestId",
    reason: "WRONG_REQUEST",
    run: (s) => verifyGrant(s.grant, { ...expected, requestId: "req-FAKE-0002" }, signer, s.clock, s.store),
  },
  {
    name: "paramsDigest mismatch",
    reason: "PARAMS_MISMATCH",
    run: (s) => verifyGrant(s.grant, { ...expected, paramsDigest: paramsDigest({ other: 1 }) }, signer, s.clock, s.store),
  },
  {
    name: "expired (at expiry plus leeway)",
    reason: "EXPIRED",
    run: (s) => { s.setNow(T0 + 32_000); return verifyGrant(s.grant, expected, signer, s.clock, s.store); },
  },
  {
    name: "expired (long after)",
    reason: "EXPIRED",
    run: (s) => { s.setNow(T0 + 3_600_000); return verifyGrant(s.grant, expected, signer, s.clock, s.store); },
  },
  {
    name: "not yet valid",
    reason: "NOT_YET_VALID",
    run: (s) => { s.setNow(T0 - 2001); return verifyGrant(s.grant, expected, signer, s.clock, s.store); },
  },
  {
    name: "policyVersion mismatch",
    reason: "POLICY_VERSION_MISMATCH",
    run: (s) => verifyGrant(s.grant, { ...expected, policyVersion: "policy-FAKE-2" }, signer, s.clock, s.store),
  },
  {
    name: "approvalId mismatch",
    reason: "APPROVAL_MISMATCH",
    run: (s) => verifyGrant(s.grant, { ...expected, expectedApprovalId: "apr-FAKE-0002" }, signer, s.clock, s.store),
  },
  {
    name: "approval required but grant has none",
    reason: "APPROVAL_REQUIRED",
    run: async (s) => {
      const { approvalId: _omit, ...rest } = input;
      const g = await issueGrant(rest, signer, s.clock, 30);
      return verifyGrant(g, { ...expected, requireApproval: true }, signer, s.clock, s.store);
    },
  },
  {
    name: "expectedApprovalId set but grant has none",
    reason: "APPROVAL_MISMATCH",
    run: async (s) => {
      const { approvalId: _omit, ...rest } = input;
      const g = await issueGrant(rest, signer, s.clock, 30);
      return verifyGrant(g, { ...expected, expectedApprovalId: "apr-FAKE-0001" }, signer, s.clock, s.store);
    },
  },
  {
    name: "params given and digest differs",
    reason: "PARAMS_MISMATCH",
    run: (s) => {
      const { paramsDigest: _d, ...rest } = expected;
      return verifyGrant(s.grant, { ...rest, params: { ...params, reason: "FAKE-other" } }, signer, s.clock, s.store);
    },
  },
  {
    name: "params not canonicalizable",
    reason: "PARAMS_MISMATCH",
    run: (s) => {
      const { paramsDigest: _d, ...rest } = expected;
      return verifyGrant(s.grant, { ...rest, params: { a: 1.5 } }, signer, s.clock, s.store);
    },
  },
  {
    name: "neither params nor paramsDigest given",
    reason: "INVALID_EXPECTATION",
    run: (s) => {
      const { paramsDigest: _d, ...rest } = expected;
      return verifyGrant(s.grant, rest, signer, s.clock, s.store);
    },
  },
  {
    name: "both params and paramsDigest given",
    reason: "INVALID_EXPECTATION",
    run: (s) => verifyGrant(s.grant, { ...expected, params }, signer, s.clock, s.store),
  },
  {
    name: "ttl longer than 300 s",
    reason: "TTL_TOO_LONG",
    run: (s) => signedClaims(s, { expiresAt: "2025-06-01T09:15:01Z" }),
  },
  {
    name: "expiresAt not after issuedAt",
    reason: "MALFORMED_GRANT",
    run: (s) => signedClaims(s, { expiresAt: "2025-06-01T09:10:00Z" }),
  },
  {
    name: "non-canonical base64url signature",
    reason: "BAD_SIGNATURE",
    run: (s) => {
      // The last char of a 43-char signature carries 2 padding bits; flip one so it decodes to the same bytes.
      const sig = s.grant.signature;
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
      const idx = alphabet.indexOf(sig.slice(-1));
      const alt = alphabet[idx ^ 1] as string;
      return verifyGrant({ ...s.grant, signature: sig.slice(0, -1) + alt }, expected, signer, s.clock, s.store);
    },
  },
  {
    name: "signed by a different key",
    reason: "BAD_SIGNATURE",
    run: (s) => verifyGrant(s.grant, expected, hmacTestSigner(new Uint8Array(32).fill(9), "FAKE-key-a"), s.clock, s.store),
  },
  {
    name: "forged signature",
    reason: "BAD_SIGNATURE",
    run: (s) => verifyGrant({ ...s.grant, signature: "A".repeat(43) }, expected, signer, s.clock, s.store),
  },
  {
    name: "short signature",
    reason: "BAD_SIGNATURE",
    run: (s) => verifyGrant({ ...s.grant, signature: "AAAA" }, expected, signer, s.clock, s.store),
  },
  {
    name: "extra field on grant",
    reason: "MALFORMED_GRANT",
    run: (s) => verifyGrant({ ...s.grant, extra: 1 }, expected, signer, s.clock, s.store),
  },
  {
    name: "extra field on claims",
    reason: "MALFORMED_GRANT",
    run: (s) => verifyGrant({ ...s.grant, claims: { ...s.grant.claims, admin: true } }, expected, signer, s.clock, s.store),
  },
  {
    name: "missing signature",
    reason: "MALFORMED_GRANT",
    run: (s) => verifyGrant({ claims: s.grant.claims }, expected, signer, s.clock, s.store),
  },
  {
    name: "bad digest shape",
    reason: "MALFORMED_GRANT",
    run: (s) => verifyGrant({ ...s.grant, claims: { ...s.grant.claims, paramsDigest: "ABC" } }, expected, signer, s.clock, s.store),
  },
  {
    name: "unknown operation",
    reason: "MALFORMED_GRANT",
    run: (s) => verifyGrant({ ...s.grant, claims: { ...s.grant.claims, operation: "x.y" } }, expected, signer, s.clock, s.store),
  },
  ...[null, undefined, "grant", 42, [], {}].map((bad) => ({
    name: `non-object input ${JSON.stringify(bad) ?? "undefined"}`,
    reason: "MALFORMED_GRANT",
    run: (s: Awaited<ReturnType<typeof setup>>) => verifyGrant(bad, expected, signer, s.clock, s.store),
  })),
];

for (const c of rejections) {
  test(`rejects: ${c.name}`, async () => {
    const s = await setup();
    const r = (await c.run(s)) as { ok: boolean; reason?: string };
    assert.equal(r.ok, false);
    assert.equal(r.reason, c.reason);
  });
}

test("rejected verification does not consume the grant", async () => {
  const s = await setup();
  const bad = await verifyGrant(s.grant, { ...expected, operation: "intune.device.get" }, signer, s.clock, s.store);
  assert.equal(bad.ok, false);
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
});

test("replay is rejected", async () => {
  const s = await setup();
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
  const again = await verifyGrant(s.grant, expected, signer, s.clock, s.store);
  assert.deepEqual(again, { ok: false, reason: "REPLAYED" });
});

test("concurrent verification succeeds exactly once", async () => {
  const s = await setup();
  const results = await Promise.all(
    Array.from({ length: 10 }, () => verifyGrant(s.grant, expected, signer, s.clock, s.store)),
  );
  assert.equal(results.filter((r) => r.ok).length, 1);
});

test("store failure fails closed and verifyGrant does not throw", async () => {
  const s = await setup();
  const failing: UsedGrantStore = { markUsed: () => Promise.reject(new Error("db down")) };
  assert.deepEqual(await verifyGrant(s.grant, expected, signer, s.clock, failing), { ok: false, reason: "STORE_ERROR" });
  const throwingSigner = { ...signer, verify: () => Promise.reject(new Error("kms down")) };
  assert.deepEqual(await verifyGrant(s.grant, expected, throwingSigner, s.clock, s.store), { ok: false, reason: "INTERNAL_ERROR" });
  const badClock = { now: () => { throw new Error("clock"); } };
  assert.deepEqual(await verifyGrant(s.grant, expected, signer, badClock, s.store), { ok: false, reason: "INTERNAL_ERROR" });
});

test("a store that answers anything but true is treated as replay", async () => {
  const s = await setup();
  const odd = { markUsed: () => Promise.resolve("yes") } as unknown as UsedGrantStore;
  assert.deepEqual(await verifyGrant(s.grant, expected, signer, s.clock, odd), { ok: false, reason: "REPLAYED" });
});

test("signature is checked before claims are trusted", async () => {
  const s = await setup();
  // Claims are altered to match a different request AND expired; signature check must win.
  const g = clone(s.grant) as { claims: Record<string, unknown> };
  g.claims["requestId"] = "req-FAKE-0002";
  s.setNow(T0 + 3_600_000);
  const r = await verifyGrant(g, { ...expected, requestId: "req-FAKE-0002" }, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
});

const tampers: Array<[string, (c: Record<string, unknown>) => void]> = [
  ["keyId", (c) => { c["keyId"] = "FAKE-key-b"; }],
  ["grantId", (c) => { c["grantId"] = "grt-FAKE-other"; }],
  ["requestId", (c) => { c["requestId"] = "req-FAKE-other"; }],
  ["operation", (c) => { c["operation"] = "intune.device.get"; }],
  ["target.id", (c) => { (c["target"] as Record<string, unknown>)["id"] = "md-FAKE-other"; }],
  ["target.type", (c) => { (c["target"] as Record<string, unknown>)["type"] = "user"; }],
  ["paramsDigest", (c) => { c["paramsDigest"] = "0".repeat(64); }],
  ["approvalId", (c) => { c["approvalId"] = "apr-FAKE-other"; }],
  ["approvalId removed", (c) => { delete c["approvalId"]; }],
  ["policyVersion", (c) => { c["policyVersion"] = "policy-FAKE-2"; }],
  ["issuedAt", (c) => { c["issuedAt"] = "2025-06-01T09:00:00Z"; }],
  ["expiresAt", (c) => { c["expiresAt"] = "2025-06-01T10:10:00Z"; }],
  ["nonce", (c) => { c["nonce"] = "AAAAAAAAAAAAAAAAAAAAAA"; }],
];

for (const [field, mutate] of tampers) {
  test(`tampering ${field} breaks the signature`, async () => {
    const s = await setup();
    const g = clone(s.grant) as { claims: Record<string, unknown> };
    mutate(g.claims);
    assert.ok(isGrant(g), "tampered grant must still be well-formed");
    const r = await verifyGrant(g, expected, signer, s.clock, s.store);
    assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
  });
}

test("signer verify rejects wrong lengths without throwing", async () => {
  const bytes = new TextEncoder().encode("x");
  const mac = await signer.sign(bytes);
  assert.equal(await signer.verify(bytes, mac), true);
  assert.equal(await signer.verify(bytes, mac.slice(1)), false);
  assert.equal(await signer.verify(bytes, new Uint8Array(0)), false);
  assert.equal(await signer.verify(bytes, new Uint8Array(64)), false);
  assert.throws(() => hmacTestSigner(new Uint8Array(4)));
});

test("signature comparison is constant time by construction", () => {
  const src = readFileSync(new URL("../src/signer.ts", import.meta.url), "utf8");
  assert.match(src, /timingSafeEqual\(/);
  const grantsSrc = readFileSync(new URL("../src/grants.ts", import.meta.url), "utf8");
  // No direct comparison of signature or mac values outside the signer.
  assert.doesNotMatch(grantsSrc, /signature\s*[!=]==/);
  assert.doesNotMatch(grantsSrc, /\bmac\s*[!=]==/);
});

test("src has no ambient clock and no logging", () => {
  for (const f of ["grants.ts", "signer.ts", "canonical.ts", "types.ts", "index.ts"]) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /Date\.now\(|new Date\(\)/, f);
    assert.doesNotMatch(src, /console\./, f);
    assert.doesNotMatch(src, /process\.env/, f);
  }
});

test("nothing is written to console during issue and verify", async () => {
  const calls: unknown[] = [];
  const names = ["log", "info", "warn", "error", "debug"] as const;
  const saved = names.map((n) => console[n]);
  for (const n of names) console[n] = (...a: unknown[]) => { calls.push(a); };
  try {
    const s = await setup();
    await verifyGrant(s.grant, expected, signer, s.clock, s.store);
    await verifyGrant(s.grant, expected, signer, s.clock, s.store);
    await verifyGrant({ junk: true }, expected, signer, s.clock, s.store);
  } finally {
    names.forEach((n, i) => { console[n] = saved[i] as never; });
  }
  assert.equal(calls.length, 0);
});

test("repo fixtures: valid Grant shape accepted, invalid rejected", async () => {
  const dir = new URL("../../contracts/fixtures/", import.meta.url);
  const read = (p: string): unknown => JSON.parse(readFileSync(new URL(p, dir), "utf8"));
  assert.ok(isGrant(read("valid/Grant.wipe.json")));
  assert.ok(isGrantClaims(read("valid/GrantClaims.wipe.json")));
  assert.ok(!isGrant(read("invalid/Grant.missing-signature.json")));
  assert.ok(!isGrantClaims(read("invalid/GrantClaims.bad-digest.json")));
  assert.ok(!isGrantClaims(read("invalid/GrantClaims.extra-property.json")));
  assert.ok(!isGrantClaims(read("invalid/GrantClaims.missing-keyId.json")));
  // The fixture signature is a placeholder and must not verify with the test key.
  const s = await setup();
  const r = await verifyGrant(read("valid/Grant.wipe.json"), expected, signer, { now: () => Date.UTC(2025, 5, 1, 9, 10, 5) }, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
});

test("MAC covers the domain prefix: a MAC over bare canonical claims is rejected", async () => {
  const s = await setup();
  const bare = new TextEncoder().encode(canonicalJson(s.grant.claims));
  const signature = Buffer.from(await signer.sign(bare)).toString("base64url");
  const r = await verifyGrant({ claims: s.grant.claims, signature }, expected, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
  const prefixed = new TextEncoder().encode(GRANT_MAC_DOMAIN + canonicalJson(s.grant.claims));
  const good = Buffer.from(await signer.sign(prefixed)).toString("base64url");
  assert.equal(good, s.grant.signature);
});
test("accepts matching policyVersion, approval binding and params", async () => {
  const s = await setup();
  const { paramsDigest: _d, ...rest } = expected;
  const r = await verifyGrant(
    s.grant,
    { ...rest, params, policyVersion: "policy-FAKE-1", requireApproval: true, expectedApprovalId: "apr-FAKE-0001" },
    signer, s.clock, s.store,
  );
  assert.equal(r.ok, true);
});
test("clock leeway is 2 seconds on both edges", async () => {
  for (const [delta, ok] of [[-2000, true], [31_999, true]] as const) {
    const s = await setup();
    s.setNow(T0 + delta);
    assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, ok, String(delta));
  }
});
test("ttl of exactly 300 s is accepted", async () => {
  const s = await setup(300);
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
});

test("MAC covers the domain prefix: a MAC over bare canonical claims is rejected", async () => {
  const s = await setup();
  const bare = new TextEncoder().encode(canonicalJson(s.grant.claims));
  const signature = Buffer.from(await signer.sign(bare)).toString("base64url");
  const r = await verifyGrant({ claims: s.grant.claims, signature }, expected, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
  const prefixed = new TextEncoder().encode(GRANT_MAC_DOMAIN + canonicalJson(s.grant.claims));
  const good = Buffer.from(await signer.sign(prefixed)).toString("base64url");
  assert.equal(good, s.grant.signature);
});
test("accepts matching policyVersion, approval binding and params", async () => {
  const s = await setup();
  const { paramsDigest: _d, ...rest } = expected;
  const r = await verifyGrant(
    s.grant,
    { ...rest, params, policyVersion: "policy-FAKE-1", requireApproval: true, expectedApprovalId: "apr-FAKE-0001" },
    signer, s.clock, s.store,
  );
  assert.equal(r.ok, true);
});
test("clock leeway is 2 seconds on both edges", async () => {
  for (const delta of [-2000, 31_999]) {
    const s = await setup();
    s.setNow(T0 + delta);
    assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true, String(delta));
  }
});
test("ttl of exactly 300 s is accepted", async () => {
  const s = await setup(300);
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
});

test("MAC covers the domain prefix: a MAC over bare canonical claims is rejected", async () => {
  const s = await setup();
  const bare = new TextEncoder().encode(canonicalJson(s.grant.claims));
  const signature = Buffer.from(await signer.sign(bare)).toString("base64url");
  const r = await verifyGrant({ claims: s.grant.claims, signature }, expected, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
  const prefixed = new TextEncoder().encode(GRANT_MAC_DOMAIN + canonicalJson(s.grant.claims));
  const good = Buffer.from(await signer.sign(prefixed)).toString("base64url");
  assert.equal(good, s.grant.signature);
});
test("accepts matching policyVersion, approval binding and params", async () => {
  const s = await setup();
  const { paramsDigest: _d, ...rest } = expected;
  const r = await verifyGrant(
    s.grant,
    { ...rest, params, policyVersion: "policy-FAKE-1", requireApproval: true, expectedApprovalId: "apr-FAKE-0001" },
    signer, s.clock, s.store,
  );
  assert.equal(r.ok, true);
});
test("clock leeway is 2 seconds on both edges", async () => {
  for (const delta of [-2000, 31_999]) {
    const s = await setup();
    s.setNow(T0 + delta);
    assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true, String(delta));
  }
});
test("ttl of exactly 300 s is accepted", async () => {
  const s = await setup(300);
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
});

test("issueGrant puts signer.keyId into the claims and the MAC covers it", async () => {
  const s = await setup();
  assert.equal(s.grant.claims.keyId, "FAKE-key-a");
  const other = hmacTestSigner(KEY, "FAKE-key-b");
  const g = await issueGrant(input, other, s.clock, 30);
  assert.equal(g.claims.keyId, "FAKE-key-b");
});

test("a grant whose keyId differs from the verifier's signer is rejected with KEY_ID_MISMATCH", async () => {
  const s = await setup();
  const other = hmacTestSigner(KEY, "FAKE-key-b");
  // Same key bytes, so the MAC is valid; only the key id differs.
  const g = await issueGrant(input, other, s.clock, 30);
  const r = await verifyGrant(g, expected, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "KEY_ID_MISMATCH" });
});

test("rotation: verifier picks the signer by claims.keyId before verifying", async () => {
  const s = await setup();
  const keys = new Map([
    ["FAKE-key-a", hmacTestSigner(new Uint8Array(32).fill(7), "FAKE-key-a")],
    ["FAKE-key-b", hmacTestSigner(new Uint8Array(32).fill(9), "FAKE-key-b")],
  ]);
  const g = await issueGrant(input, keys.get("FAKE-key-b")!, s.clock, 30);
  const picked = keys.get(g.claims.keyId);
  assert.ok(picked);
  const r = await verifyGrant(g, expected, picked, s.clock, s.store);
  assert.equal(r.ok, true);
});

test("expected.keyId pin rejects a different key id", async () => {
  const s = await setup();
  const r = await verifyGrant(s.grant, { ...expected, keyId: "FAKE-key-z" }, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "KEY_ID_MISMATCH" });
  const ok = await verifyGrant(s.grant, { ...expected, keyId: "FAKE-key-a" }, signer, s.clock, s.store);
  assert.equal(ok.ok, true);
});

test("a grant without keyId is malformed", async () => {
  const s = await setup();
  const g = clone(s.grant) as { claims: Record<string, unknown> };
  delete g.claims["keyId"];
  assert.ok(!isGrant(g));
  const r = await verifyGrant(g, expected, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "MALFORMED_GRANT" });
});
test("a malformed grantId is MALFORMED_GRANT (and isGrantClaims rejects it)", async () => {
  const { clock, store, grant } = await setup();
  for (const bad of [123, {}, "", null, "-bad start", "has space", "x".repeat(129)]) {
    const g = clone(grant);
    (g["claims"] as Record<string, unknown>)["grantId"] = bad;
    assert.equal(isGrantClaims(g["claims"]), false);
    assert.deepEqual(await verifyGrant(g, expected, signer, clock, store), { ok: false, reason: "MALFORMED_GRANT" });
  }
  const missing = clone(grant);
  delete (missing["claims"] as Record<string, unknown>)["grantId"];
  assert.deepEqual(await verifyGrant(missing, expected, signer, clock, store), { ok: false, reason: "MALFORMED_GRANT" });
});

test("every required claim is validated with its type", async () => {
  const { grant } = await setup();
  const bad: Array<[string, unknown]> = [
    ["keyId", 1], ["grantId", 1], ["requestId", 1], ["operation", "nope"], ["target", "x"],
    ["paramsDigest", "A".repeat(64)], ["approvalId", ""], ["policyVersion", {}],
    ["issuedAt", "2025-06-01"], ["expiresAt", 5], ["nonce", "has space"],
  ];
  for (const [k, v] of bad) {
    const c = clone(grant)["claims"] as Record<string, unknown>;
    c[k] = v;
    assert.equal(isGrantClaims(c), false, k);
  }
});

const KEY_NEW = new Uint8Array(32).fill(9);
const oldSigner = signer;
const newSigner = hmacTestSigner(KEY_NEW, "FAKE-key-b");

test("key ring: a grant signed with the old key still verifies after rotation", async () => {
  const { clock, store, grant } = await setup();
  const ring = createKeyRing([newSigner, oldSigner]);
  assert.deepEqual(await verifyGrant(grant, expected, ring, clock, store), { ok: true, claims: grant.claims });
  const fresh = await issueGrant(input, newSigner, clock, 30);
  assert.equal((await verifyGrant(fresh, expected, ring, clock, new InMemoryUsedGrantStore())).ok, true);
});

test("key ring: unknown or malformed keyId is rejected before anything else", async () => {
  const { clock, grant } = await setup();
  const ring = createKeyRing([newSigner]);
  const calls: string[] = [];
  const spy = { get: (id: string) => (calls.push(id), ring.get(id)) };
  const store: UsedGrantStore = { markUsed: () => { throw new Error("must not be reached"); } };
  assert.deepEqual(await verifyGrant(grant, expected, spy, clock, store), { ok: false, reason: "UNKNOWN_KEY_ID" });
  assert.deepEqual(calls, ["FAKE-key-a"]);
  // Unknown id wins even when the rest of the grant is garbage.
  const junk = clone(grant);
  (junk["claims"] as Record<string, unknown>)["nonce"] = 5;
  assert.deepEqual(await verifyGrant(junk, expected, ring, clock, store), { ok: false, reason: "UNKNOWN_KEY_ID" });
  for (const g of [null, "x", {}, { claims: null }, { claims: { keyId: 5 } }]) {
    assert.deepEqual(await verifyGrant(g, expected, ring, clock, store), { ok: false, reason: "MALFORMED_GRANT" });
  }
});

test("key ring cannot be used to downgrade: the chosen key must verify and match claims.keyId", async () => {
  const { clock, store, grant } = await setup();
  // Forged keyId pointing at another key: signature fails.
  const forged = clone(grant);
  (forged["claims"] as Record<string, unknown>)["keyId"] = "FAKE-key-b";
  assert.deepEqual(
    await verifyGrant(forged, expected, createKeyRing([oldSigner, newSigner]), clock, store),
    { ok: false, reason: "BAD_SIGNATURE" },
  );
  // A ring that hands back a signer under a different id: the keyId check still rejects.
  const lying = { get: () => oldSigner };
  const asB = await issueGrant(input, newSigner, clock, 30);
  assert.deepEqual(await verifyGrant(asB, expected, lying, clock, store), { ok: false, reason: "BAD_SIGNATURE" });
  const sameMac = { get: () => ({ ...oldSigner, keyId: "FAKE-key-other" }) };
  assert.deepEqual(await verifyGrant(grant, expected, sameMac, clock, store), { ok: false, reason: "KEY_ID_MISMATCH" });
  // expected.keyId pin still applies with a ring.
  assert.deepEqual(
    await verifyGrant(grant, { ...expected, keyId: "FAKE-key-b" }, createKeyRing([oldSigner]), clock, store),
    { ok: false, reason: "KEY_ID_MISMATCH" },
  );
  // Neither or both of signer and ring: rejected.
  assert.deepEqual(await verifyGrant(grant, expected, {} as never, clock, store), { ok: false, reason: "INTERNAL_ERROR" });
  assert.deepEqual(
    await verifyGrant(grant, expected, { ...oldSigner, get: () => oldSigner } as never, clock, store),
    { ok: false, reason: "INTERNAL_ERROR" },
  );
  // A throwing ring fails closed.
  const boom = { get: () => { throw new Error("x"); } };
  assert.deepEqual(await verifyGrant(grant, expected, boom, clock, store), { ok: false, reason: "INTERNAL_ERROR" });
});

test("createKeyRing rejects duplicate key ids and returns undefined for unknown ids", () => {
  assert.throws(() => createKeyRing([oldSigner, oldSigner]));
  assert.equal(createKeyRing([oldSigner]).get("FAKE-nope"), undefined);
  assert.equal(createKeyRing([oldSigner]).get("__proto__"), undefined);
});