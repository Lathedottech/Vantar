import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { canonicalHash, canonicalJson } from "../src/canonical-json.ts";

const vectors = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "contracts", "fixtures", "hash-vectors.json"), "utf8"),
);

test("canonical JSON matches Team A audit-chain vectors", () => {
  for (const v of vectors.auditChain) {
    assert.equal(canonicalJson(v.event), v.canonical, v.fixtureCase);
    assert.equal(canonicalHash(v.event), v.eventHash, v.fixtureCase);
  }
});

test("canonical JSON matches Team A params-digest vector", () => {
  assert.equal(canonicalJson(vectors.paramsDigest.params), vectors.paramsDigest.canonical);
  assert.equal(canonicalHash(vectors.paramsDigest.params), vectors.paramsDigest.sha256);
});

test("canonical JSON sorts keys at every level and keeps array order", () => {
  assert.equal(canonicalJson({ b: [3, { z: 1, a: 2 }], a: null, c: true }), '{"a":null,"b":[3,{"a":2,"z":1}],"c":true}');
});

test("canonical JSON refuses values outside the subset", () => {
  for (const bad of [1.5, Number.NaN, 2 ** 60, "caf\u00e9", undefined, () => 1, new Date(0)]) {
    assert.throws(() => canonicalJson(bad));
  }
});
