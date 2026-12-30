# Intune wipe handler (A-030)

`createWipeHandler(deps).handle(request)` takes an `AdapterRequest` for `intune.device.wipe` and returns an `AdapterResponse`. It never throws. Errors carry a contract `errorCode` and a fixed token in `data.refusal`. No message text, argument value, token or Graph body is returned.

## Order of checks

1. Configuration check (mode, fixed wipe parameters, tenant). A bad configuration refuses before any grant is consumed.
2. Grant verification (`verifyGrant`, A-018) with the exact binding: request id, operation `intune.device.wipe`, target, digest of `params`, policy version when `expectedPolicyVersion` is configured, approval required. A successful verify consumes the grant.
3. Preconditions: `params` has exactly `managedDeviceId` and `reason`, and `managedDeviceId` equals the target. The device is in the injected registry, `isTestDevice === true`, its tenant equals the configured tenant, and its owner equals the ticket owner from the injected `ticketOwner` resolver.
4. Attempt record through `AttemptStore.begin` (idempotent on grant id and request id). A second attempt is refused.
5. Dry-run result, or the live path.

Nothing before step 4 has a side effect, and no step calls Graph. The handler has no Graph dependency in this task.

## Parameters fixed by policy

`keepEnrollmentData`, `keepUserData` and `useProtectedWipe` come from `config.wipePolicy` (decision D-039, values still open). The contract rejects extra fields in `params`, and the handler rejects them again.

## Dry-run and live guards

- Default mode is `dry-run`. A request cannot select a mode.
- Live runs only when the handler config has `mode: "live"` and `liveEnabled: true`.
- `mode: "live"` without `liveEnabled: true` is refused (`PRECONDITION_FAILED`, `LIVE_NOT_ENABLED`). `liveEnabled: true` alone stays in dry-run.
- The live path calls an injected `WipeExecutor`. No implementation ships: `notImplementedWipeExecutor` throws `NotImplementedError`. graph-auth supports GET only, and live wipe is A-031 (`needs-approval`).
- An executor timeout or thrown error gives `TIMEOUT_OUTCOME_UNKNOWN`. The handler never resends. The outcome is read from `deviceActionResults` later (A-031).
- Tests that call an executor are labelled `[TEST-ONLY live]` and force `liveEnabled` in their own config.

The Graph path and host belong to the future executor and come from injected configuration, not from this directory.

## Dry-run output

`status: "OK"`, `mode: "dry-run"`, `data.simulated: true`, `data.plannedAction` (operation, device id, fixed parameters). The `reason` text is not echoed. No `upstream` field.

## Contract gaps

- `AdapterRequest` has no ticket owner field. The handler takes the owner from an injected resolver keyed by `context.taskId` and `context.sessionId`.
- `TestDevice` in `services/authority-engine/src/registries.ts` has no test-device flag and an optional `tenantId`. The handler requires `isTestDevice === true` and a tenant, so that registry must be extended or wrapped before it is wired in.
- The contract does not say which status a dry-run returns. This handler uses `OK`, not `ACCEPTED` (the fixture `AdapterResponse.accepted.json` uses `ACCEPTED` with `dry-run`). Needs an owner decision.
- `npm test` globs `services/*/test/**`, which does not match `services/execution-adapters/intune/test`. Run the tests with `node --test "services/execution-adapters/intune/test/*.test.ts"` until the glob is extended.
