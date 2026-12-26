import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  InMemoryUsedGrantStore,
  canonicalJson,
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

function setup(ttl = 30) {
  let now = T0;
  const clock = { now: () => now };
  const store = new InMemoryUsedGrantStore();
  const grant = issueGrant(input, signer, clock, ttl);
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
  const { clock, store, grant } = setup();
  assert.ok(isGrant(grant));
  assert.deepEqual(Object.keys(grant).sort(), ["claims", "signature"]);
  assert.equal(grant.claims.issuedAt, "2025-06-01T09:10:00Z");
  assert.equal(grant.claims.expiresAt, "2025-06-01T09:10:30Z");
  assert.equal(grant.claims.approvalId, "apr-FAKE-0001");
  const r = await verifyGrant(grant, expected, signer, clock, store);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.claims, grant.claims);
});

test("grant ids and nonces are unique", () => {
  const { clock } = setup();
  const a = issueGrant(input, signer, clock, 30);
  const b = issueGrant(input, signer, clock, 30);
  assert.notEqual(a.claims.grantId, b.claims.grantId);
  assert.notEqual(a.claims.nonce, b.claims.nonce);
});

test("optional approvalId can be omitted", async () => {
  const { clock, store } = setup();
  const { approvalId: _omit, ...rest } = input;
  const g = issueGrant(rest, signer, clock, 30);
  assert.ok(!("approvalId" in g.claims));
  assert.equal((await verifyGrant(g, expected, signer, clock, store)).ok, true);
});

test("issueGrant rejects bad ttl and bad input", () => {
  const { clock } = setup();
  for (const ttl of [0, -1, 301, 1.5, NaN]) assert.throws(() => issueGrant(input, signer, clock, ttl));
  assert.throws(() => issueGrant({ ...input, paramsDigest: "nope" }, signer, clock, 30));
  assert.throws(() => issueGrant({ ...input, operation: "x.y" as never }, signer, clock, 30));
});

const rejections: Array<{
  name: string;
  reason: string;
  run: (s: ReturnType<typeof setup>) => Promise<unknown> | unknown;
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
    name: "expired (at expiry instant)",
    reason: "EXPIRED",
    run: (s) => { s.setNow(T0 + 30_000); return verifyGrant(s.grant, expected, signer, s.clock, s.store); },
  },
  {
    name: "expired (long after)",
    reason: "EXPIRED",
    run: (s) => { s.setNow(T0 + 3_600_000); return verifyGrant(s.grant, expected, signer, s.clock, s.store); },
  },
  {
    name: "not yet valid",
    reason: "NOT_YET_VALID",
    run: (s) => { s.setNow(T0 - 1000); return verifyGrant(s.grant, expected, signer, s.clock, s.store); },
  },
  {
    name: "wrong keyId",
    reason: "KEY_ID_MISMATCH",
    run: (s) => verifyGrant(s.grant, { ...expected, keyId: "FAKE-key-b" }, signer, s.clock, s.store),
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
    run: (s: ReturnType<typeof setup>) => verifyGrant(bad, expected, signer, s.clock, s.store),
  })),
];

for (const c of rejections) {
  test(`rejects: ${c.name}`, async () => {
    const s = setup();
    const r = (await c.run(s)) as { ok: boolean; reason?: string };
    assert.equal(r.ok, false);
    assert.equal(r.reason, c.reason);
  });
}

test("rejected verification does not consume the grant", async () => {
  const s = setup();
  const bad = await verifyGrant(s.grant, { ...expected, operation: "intune.device.get" }, signer, s.clock, s.store);
  assert.equal(bad.ok, false);
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
});

test("replay is rejected", async () => {
  const s = setup();
  assert.equal((await verifyGrant(s.grant, expected, signer, s.clock, s.store)).ok, true);
  const again = await verifyGrant(s.grant, expected, signer, s.clock, s.store);
  assert.deepEqual(again, { ok: false, reason: "REPLAYED" });
});

test("concurrent verification succeeds exactly once", async () => {
  const s = setup();
  const results = await Promise.all(
    Array.from({ length: 10 }, () => verifyGrant(s.grant, expected, signer, s.clock, s.store)),
  );
  assert.equal(results.filter((r) => r.ok).length, 1);
});

test("store failure fails closed and verifyGrant does not throw", async () => {
  const s = setup();
  const failing: UsedGrantStore = { markUsed: () => Promise.reject(new Error("db down")) };
  assert.deepEqual(await verifyGrant(s.grant, expected, signer, s.clock, failing), { ok: false, reason: "STORE_ERROR" });
  const throwingSigner = { ...signer, verify: () => { throw new Error("kms down"); } };
  assert.deepEqual(await verifyGrant(s.grant, expected, throwingSigner, s.clock, s.store), { ok: false, reason: "INTERNAL_ERROR" });
  const badClock = { now: () => { throw new Error("clock"); } };
  assert.deepEqual(await verifyGrant(s.grant, expected, signer, badClock, s.store), { ok: false, reason: "INTERNAL_ERROR" });
});

test("a store that answers anything but true is treated as replay", async () => {
  const s = setup();
  const odd = { markUsed: () => Promise.resolve("yes") } as unknown as UsedGrantStore;
  assert.deepEqual(await verifyGrant(s.grant, expected, signer, s.clock, odd), { ok: false, reason: "REPLAYED" });
});

test("signature is checked before claims are trusted", async () => {
  const s = setup();
  // Claims are altered to match a different request AND expired; signature check must win.
  const g = clone(s.grant) as { claims: Record<string, unknown> };
  g.claims["requestId"] = "req-FAKE-0002";
  s.setNow(T0 + 3_600_000);
  const r = await verifyGrant(g, { ...expected, requestId: "req-FAKE-0002" }, signer, s.clock, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
});

const tampers: Array<[string, (c: Record<string, unknown>) => void]> = [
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
    const s = setup();
    const g = clone(s.grant) as { claims: Record<string, unknown> };
    mutate(g.claims);
    assert.ok(isGrant(g), "tampered grant must still be well-formed");
    const r = await verifyGrant(g, expected, signer, s.clock, s.store);
    assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
  });
}

test("signer verify rejects wrong lengths without throwing", () => {
  const bytes = new TextEncoder().encode("x");
  const mac = signer.sign(bytes);
  assert.equal(signer.verify(bytes, mac), true);
  assert.equal(signer.verify(bytes, mac.slice(1)), false);
  assert.equal(signer.verify(bytes, new Uint8Array(0)), false);
  assert.equal(signer.verify(bytes, new Uint8Array(64)), false);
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
    const s = setup();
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
  // The fixture signature is a placeholder and must not verify with the test key.
  const s = setup();
  const r = await verifyGrant(read("valid/Grant.wipe.json"), expected, signer, { now: () => Date.UTC(2025, 5, 1, 9, 10, 5) }, s.store);
  assert.deepEqual(r, { ok: false, reason: "BAD_SIGNATURE" });
});
