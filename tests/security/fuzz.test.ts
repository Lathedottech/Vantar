import assert from "node:assert/strict";
import { test } from "node:test";
import { checkInvariant, generateCase, makeRng, runProofCase } from "./support/proof.ts";
import type { ProofCase } from "./support/proof.ts";

/**
 * Layer 2 (SEC-14). Random requests (valid and corrupted parts) combined with random injected faults.
 * Faults include requestId replay (same request resubmitted sequentially or concurrently, same or another session).
 * Invariant: the adapter is called only after a written ALLOW decision, a verified grant and every
 * pre-execution audit write; the pipeline never throws; results are always contract-shaped.
 * Fixed seeds. A failure prints seed, iteration and the case JSON: store that JSON in
 * tests/security/regressions/ (see README).
 */

const SEEDS: readonly number[] = [0x5eed0001, 0x5eed0002, 0x5eed0003, 0xa052a052, 0x00c0ffee];
const ITERATIONS_PER_SEED = 1100;
const TOTAL_BUDGET_MS = 18_000;

test(`[SEC-14] ${SEEDS.length * ITERATIONS_PER_SEED} random request/fault cases keep the blocked-never-executes invariant`, async () => {
  const started = Date.now();
  let iterations = 0;
  let allowed = 0;
  let adapterCalls = 0;
  let replays = 0;
  let replaysExecuted = 0;
  let replaysConcurrent = 0;
  let replaysCrossSession = 0;
  const failures: string[] = [];
  for (const seed of SEEDS) {
    const rng = makeRng(seed);
    for (let i = 0; i < ITERATIONS_PER_SEED; i += 1) {
      const c: ProofCase = generateCase(rng, `${seed.toString(16)}-${i}`);
      const run = await runProofCase(c);
      iterations += 1;
      if (run.result?.state === "COMPLETED") allowed += 1;
      adapterCalls += run.adapterCalls.length;
      if (c.replay !== undefined) {
        replays += 1;
        if (run.adapterCalls.length === 1) replaysExecuted += 1;
        if (c.replay.concurrent) replaysConcurrent += 1;
        if (c.replay.crossSession) replaysCrossSession += 1;
      }
      const violations = checkInvariant(run);
      if (violations.length > 0) {
        failures.push(`seed=0x${seed.toString(16)} iteration=${i}\n  ${violations.join("\n  ")}\n  case=${JSON.stringify(c).slice(0, 2000)}`);
        if (failures.length >= 3) break;
      }
    }
    if (failures.length >= 3) break;
  }
  const elapsed = Date.now() - started;
  console.log(`# fuzz: ${iterations} iterations, ${allowed} completed, ${adapterCalls} adapter calls, ${replays} replay cases (${replaysConcurrent} concurrent, ${replaysCrossSession} cross-session, ${replaysExecuted} executed once), ${elapsed} ms`);
  assert.deepEqual(failures, [], `counterexample(s):\n${failures.join("\n")}`);
  assert.ok(iterations >= 5000, `only ${iterations} iterations`);
  assert.ok(allowed > 100, `generator too hostile: only ${allowed} completed requests`);
  assert.ok(replays >= 1000 && replaysConcurrent >= 300 && replaysCrossSession >= 300, `too few replay cases: ${replays}/${replaysConcurrent}/${replaysCrossSession}`);
  assert.ok(replaysExecuted >= 50, `replay generator never lets the first copy execute: ${replaysExecuted}`);
  assert.ok(elapsed < TOTAL_BUDGET_MS, `took ${elapsed} ms`);
});

test("[SEC-14] the generator is deterministic for a seed", () => {
  const a = makeRng(42);
  const b = makeRng(42);
  for (let i = 0; i < 50; i += 1) assert.equal(JSON.stringify(generateCase(a, `x-${i}`)), JSON.stringify(generateCase(b, `x-${i}`)));
});
