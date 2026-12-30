import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { checkInvariant, runProofCase } from "./support/proof.ts";
import { loadRegressions, parseRegression } from "./support/regressions.ts";

/** Replays every stored counterexample. A regression must satisfy the full invariant and its own expectations. */

const regressions = loadRegressions(join(import.meta.dirname, "regressions"));

test("[SEC-14] the regression store loads and holds at least the sample cases", () => {
  assert.ok(regressions.length >= 2);
  assert.ok(regressions.some((r) => r.sample), "sample regression present");
});

for (const r of regressions) {
  test(`[SEC-14] regression ${r.id}${r.sample ? " (sample)" : ""}`, async () => {
    const run = await runProofCase(r.proofCase);
    assert.deepEqual(checkInvariant(run), [], `${r.file}: ${r.description}`);
    if (r.expect.decision !== undefined) assert.equal(run.result?.decision, r.expect.decision);
    if (r.expect.adapterCalls !== undefined) assert.equal(run.adapterCalls.length, r.expect.adapterCalls);
  });
}

test("[SEC-14] the loader rejects malformed regression files instead of skipping them", () => {
  for (const bad of ["[]", "{}", '{"id":"x y","description":"long enough text","kind":"case"}', '{"id":"ok","description":"long enough text","kind":"nope"}',
    '{"id":"ok","description":"long enough text","kind":"fuzz-seed","seed":1.5,"iteration":0}',
    '{"id":"ok","description":"long enough text","kind":"case","case":{"request":{},"faults":{}},"expect":{"adapterCalls":-1}}']) {
    assert.throws(() => parseRegression("bad.json", bad), Error, bad);
  }
});
