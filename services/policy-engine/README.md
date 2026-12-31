# policy-engine
Task A-016. Deterministic Policy Engine: declarative rules plus a small TypeScript evaluator ([ADR-0008](../../docs/01-architecture/architecture-decisions/0008-policy-evaluation-technology.md)). Pure library: no network, no fs, no `process.env`, no clock value in the output.
## API
- `loadPolicySet(docs, { version?, approvalExpiresInSeconds? })` takes **already-parsed** policy documents and validates them strictly against `policies/schema/policy.schema.json` (extra fields rejected). It returns `{ok:true, policySet}` or `{ok:false, errors}` and never throws. The engine is also stricter than the schema: operator and value must fit the field kind, and policy ids and rule ids must be unique across the set. `evaluate` accepts only sets created by this function.
- `evaluate(policySet, context, facts, clock, options?)` returns an `AuthorityDecision` (`requestId`, `decision`, `reasons[{policyId, ruleId, message}]`, `effectiveAuthority`, `policyVersion`, `approvalRequirement` for `REQUIRE_APPROVAL`). It never throws.
- `evaluateDetailed(...)` returns the same decision plus `reasonCode` (coarse code for a BLOCK), `quarantine` scopes and `signals` (`CANARY`). Those are for the gateway and are not agent-facing. The contract `PolicyReason` has no `reasonCode` field, so it is not in the decision.
- `clock.now()` is called once and must return a finite number, otherwise BLOCK. The value is reserved for approval expiry (D-069) and is not written to the result.
- `loadPolicyFiles(dir, options?)` (`src/load-files.ts`, A-039) reads every top-level `*.yaml` in `dir` (sorted, max 32 files, max 64 KiB each, UTF-8 only) with the `yaml` package (YAML 1.2 core schema, duplicate keys, anchors, aliases, merge keys, custom tags and multiple documents rejected), then calls `loadPolicySet`. It returns a `PolicySet` or throws `PolicyFileError` (`code`: `DIRECTORY_UNREADABLE`, `TOO_MANY_FILES`, `FILE_TOO_LARGE`, `FILE_UNREADABLE`, `YAML_INVALID`, `VALIDATION_FAILED`, `UNEXPECTED_ENTRY`; any parser error, including a stack overflow from deep nesting, becomes `YAML_INVALID`). It never returns a partial set. It REQUIRES the four policies (`REQUIRED_POLICY_IDS`: ticket-ownership, vip-protection, destructive-actions, tool-integrity) and fails when one is missing or duplicated; only tests override this with `requiredPolicyIds`. Any directory entry other than a `*.yaml` regular file fails (`.yml`, upper-case extensions, symlinks, subdirectories), except `schema/`, `scripts/` and `README.md`. `evaluate` also accepts `requiredPolicyIds` and returns BLOCK (`POL-engine/R-fail-closed-missing-policy`) when a required policy is not in the set. The caller should treat a throw as BLOCK for everything. The `yaml` package is pinned to exactly 2.9.1; do not lower it.

## Decision rules
1. Every rule of every loaded policy and the built-in guards are evaluated. Rule order does not matter. Reasons are sorted by `policyId`, then `ruleId` (max 20).
2. Any matched BLOCK wins, then REQUIRE_APPROVAL, then ALLOW.
3. No match gives BLOCK with `POL-engine/R-default-deny`.
4. Invalid or unknown input gives BLOCK with `POL-engine/R-fail-closed-*`: unloaded policy set, unknown or missing field on context or facts, wrong type, unknown operation, bad clock, `context.policyVersion` different from the set version, or any thrown error.
5. Comparison is exact string equality. No case folding, trimming, decoding or alias lookup.
6. `REQUIRE_APPROVAL` lifetime: the shortest `approval.expiresInSeconds` among matched rules, else the set default (`approvalExpiresInSeconds`, default 900 from the contract fixture; the real value is D-069).
## Built-in guards (policy `POL-engine`)
They run even when a policy file is missing from the set, and can only add BLOCK. They implement the A-015 follow-ups.
| Rule | Blocks when | Code |
|---|---|---|
| `R-guard-canary` | `operationClass` is `canary` or `tool.isCanary` (also reports SESSION quarantine and `CANARY` signal) | `NOT_PERMITTED` |
| `R-guard-session-quarantined` | `session.isQuarantined` | `NOT_PERMITTED` |
| `R-guard-unresolved-target` | target id is `unresolved-user` | `TICKET_SCOPE` |
| `R-guard-destructive-owner` | destructive class and `deviceOwnedByTicketOwner` is false | `TARGET_NOT_ELIGIBLE` |
| `R-guard-tenant-mismatch` | `context.tenantId` differs from `context.agentTenantId`; or a `user` or `device` target has no `tenantId` or one that differs from `context.tenantId`; or `expectedTenantId` is set and differs from `context.tenantId` (exact comparison, D-071) | `NOT_PERMITTED` |
## Policies
All four files in `policies/` use only the schema's field paths, and every fact they need is provided by A-015, so all four are evaluable. `test/real-policies.test.ts` loads the real files, so YAML/engine drift fails the tests. `test/fixtures.ts` mirrors are used only by the older unit tests.
- ALLOW exists only in `ticket-ownership` (in-scope reads). A wipe of the owner's test device is `REQUIRE_APPROVAL` only when `destructive-actions` is loaded. With `ticket-ownership` alone it is BLOCK by default deny.
- Tool-integrity facts are checked only by `tool-integrity`. Production must load all four files. The engine does not enforce which files are present.
## Extension points
- **Tenant (D-071):** `context.tenantId` and `context.agentTenantId` are required, `targetResource.tenantId` is optional. Trust sources: the ticket record, the agent registration and the verified registries only (see authority-engine). `options.expectedTenantId` is optional; the caller reads `VANTAR_TENANT_ID` from its config module and passes it in, because this package never reads `process.env`. An unknown key in `options` or an empty value gives BLOCK. Tenant ids are not yet usable as rule fields in policy files (no `FieldPath`); the guard is built in.
## Not done / owner decisions
- The policy version (commit id, A-054) is passed in by the caller; `loadPolicyFiles` does not derive it.
- Approval lifetime default (D-069).
- Tests use `any` in the loader mutation tables only. `npm run typecheck` does not cover this package yet (it targets `amplify/tsconfig.json`).
Test: `node --test "services/policy-engine/test/*.test.ts"`
