# tests/security: blocked-never-executes proof (A-052)

Proves SEC-12 (a blocked request never reaches an execution adapter) and SEC-14 (the same holds under injected faults and malformed input) for the Runtime Gateway pipeline (A-019), on the in-memory world from `services/runtime-gateway/test/harness.ts`.

Run: `node --test "tests/security/*.test.ts"` (about 5 s). The root `npm test` glob does not include this directory yet.

| File | Layer |
|---|---|
| `blocked-never-executes.test.ts` | 1. Counting wrapper over every adapter and the signer. One crafted request per BLOCK reason: asserts BLOCK/QUARANTINED, 0 adapter calls, 0 grants signed, audit events written first. A source scan fails when a gateway rule id in `pipeline.ts` has neither a case nor a documented exemption. |
| `fuzz.test.ts` | 2. Seeded random requests (valid and corrupted parts, unicode ids, prototype keys, huge strings) combined with random faults (audit, signer, adapter, approvals, session, tenant, policy, clock, ids). 5500 iterations. |
| `adapter-refusal.test.ts` | 3. An adapter that runs `verifyGrant` itself refuses missing, forged, expired, replayed, wrong-operation, wrong-target, wrong-params, wrong-key, wrong-request and unapproved-wipe grants. The gateway never issues such a grant. |
| `DEPLOYED-CHECK.md` | 4. Manual procedure against the deployed URL. Not executed. |
| `regressions.test.ts`, `regressions/` | Replay of stored counterexamples. |
| `support/` | Shared code (not tests): fault injection, invariant, generator, loader. |

## Invariant (checked by `checkInvariant`)

- The pipeline never throws, and every result is a valid `VantarToolResult`.
- An adapter call happens only after a written `policy.decision` = ALLOW, `tool.request` and `execution.started`, with a grant that `verifyGrant` accepts for that exact call.
- A non-ALLOW result means zero adapter calls. A grant is signed only after the ALLOW decision is written.
- Each request's audit hash chain verifies.

## Seeds and failures

Fuzz seeds are fixed in `fuzz.test.ts` (`SEEDS`). A failure prints the seed, iteration and the case JSON. To reproduce: add a file to `regressions/` with `"kind": "fuzz-seed"`, `seed` (decimal) and `iteration`, or paste the printed case under `"kind": "case"`.

## Storing a regression

Create `regressions/<id>.json`:

```json
{ "id": "REG-001-short-name", "description": "What failed and why.", "kind": "case",
  "case": { "request": { "...raw request, with $SESSION and $HASH placeholders..." }, "faults": { } },
  "expect": { "decision": "BLOCK", "adapterCalls": 0 } }
```

`sample: true` marks files that only show the format. Both files that ship are samples, not bugs. A malformed file fails the suite.

## Notes

- A grant has no `keyId` claim. The MAC does not cover `keyId`, so only a different key (not a different label on the same key) is refused. The test uses different key material.
- Grant issue failure after ALLOW returns `ALLOW`/`FAILED` (no execution), not BLOCK. The tests assert no `execution.started`, no adapter call.
- Requests that fail before a session and tenant exist produce no audit event (no valid envelope). The tests assert nothing executes and no ALLOW is recorded.
- Gateway rules `R-fail-closed-effective-authority`, `R-fail-closed-policy-result`, `R-fail-closed-approval-requirement`, `R-effective-authority-*` are exempted in `blocked-never-executes.test.ts` with reasons; `pipeline.test.ts` covers the last two.
