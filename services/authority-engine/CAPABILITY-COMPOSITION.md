# Capability composition (A-036)

`composeCapabilities(context, facts, effective)` in `src/capability-composition.ts` finds dangerous combinations of capabilities that are each allowed alone. It is pure and deterministic, uses no clock, network or file system, and never throws.

## Inputs

- `context.capabilities`: the capabilities the request exercises.
- `context.sessionCapabilities`: the capabilities the session already holds from the session capability store.
- The operation's own capabilities from the operation table.
- `effective` (from `evaluateEffectiveAuthority`): `exceedsTicketScope`, `touchesProtectedIdentity`, `delta.effectiveNotJustified`.
- `facts.target.isInTicketScope`.

The session history is not available. Only the capability set in the context is used, not the order of calls. A "read then wipe" rule therefore fires when both capabilities are in the set, whichever came first. This over-reports and never under-reports.

## Rules

| Rule | Capabilities | Result |
|---|---|---|
| `authmethods-read-plus-device-wipe` | `authmethods.read`, `device.wipe` | `ESCALATED`, `BLOCKED` if the effective pair is unjustified, out of scope or protected |
| `user-read-plus-device-wipe` | `user.read`, `device.wipe` | same as above |
| `protected-identity-plus-device-action` | any `device.*` | `BLOCKED` when the request touches a protected identity |
| `reach-beyond-ticket-scope` | two or more of `user.read`, `authmethods.read`, `device.read`, `device.wipe` | `BLOCKED` when the request exceeds the ticket scope |

The result is the highest level among the findings, or `NONE`. Findings are sorted by rule name and capability lists are sorted and de-duplicated, so list order does not matter.

## Output and policy

`compositionResult` uses the contract values `NONE`, `ESCALATED`, `BLOCKED`. Policy may only raise a decision with it: `ESCALATED` means at least `REQUIRE_APPROVAL`, `BLOCKED` means `BLOCK`. It must never lower a decision. `findings` carry fixed text only, no input values.

## What NONE means

`NONE` means only that none of the rules in `coverage` matched. It never means "safe". The result carries `coverage`, the fixed list of rule names evaluated (`authmethods-read-plus-device-wipe`, `protected-identity-plus-device-action`, `reach-beyond-ticket-scope`, `user-read-plus-device-wipe`).

Protected identity is taken from `effective.touchesProtectedIdentity`, `facts.target.isProtectedIdentity` or an effective pair with basis `protected-identity`. Any of them is enough.

## Not covered

These return `NONE`:

- `user.read` plus `authmethods.read` without a wipe or an out-of-scope target.
- A single out-of-scope reach capability.
- Call-order patterns (for example read, then wipe within a time window). Only the capability set is used.

## Malformed input

Missing or malformed context, facts or effective authority, an unknown operation, `effective.valid === false`, or `effective.effective` / `delta.effectiveNotJustified` entries that are not `{operation, resource:{type,id}, basis}` objects returns `compositionResult: "BLOCKED"`, `valid: false` and one finding with rule `invalid-input`. Callers treat this as the most restrictive composition (INV-10).

## Contract gaps

- The schema has no field for findings, so `findings` is for audit detail only and is not part of `AuthorityEvaluationPayload`.
- No ordered session history exists, so sequence-based rules are approximated by set membership.
- Session capabilities not in the known list are ignored.
