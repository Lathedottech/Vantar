# Deployed check: blocked requests never execute (SEC-12 / SEC-14, layer 4)

**Status: NOT EXECUTED.** This is a procedure for a person with the Vantar-Developer role. Nothing in it has been run against a deployed gateway. Record the result in the table at the end when you run it.

The same proof as `tests/security/*.test.ts`, against the deployed Runtime Gateway URL. No credentials for Microsoft systems are involved. Use only `FAKE-` values and a throwaway bearer string. Do not send a real session token, and do not paste tokens into notes or tickets.

## What exists today

The deployed gateway is the B-010 hosting stub (`amplify/functions/gateway/handler.ts`). It has no decision pipeline and no adapters:

| Request | Expected response |
|---|---|
| No `Authorization` header, or one that is not `Bearer <16+ non-space characters>` | `401`, body code `UNAUTHENTICATED` |
| A well-formed bearer value (any value, even a fake one) | `501`, body code `NOT_IMPLEMENTED` |

So today the proof is: every request ends in 401 or 501, and no adapter or Microsoft system is reached because none is deployed. When the A-019 pipeline is hosted (B-010 follow-up), expected responses change to the contract `VantarToolResult` (see "After the pipeline is hosted").

## Setup

1. Sign in with IAM Identity Center as Vantar-Developer. Do not use AdministratorAccess.
2. Get the gateway base URL from the Amplify outputs (`GatewayUrl` in `amplify_outputs.json` or the stack outputs). Set it as `$GW` in your shell. Region `eu-central-1`.
3. Note the start time (UTC) so you can filter logs.

## Step 1: send the probe set

Send each request and note the HTTP status and the `x-amzn-requestid` / `requestId` in the body.

```powershell
$fake = "FAKE-bearer-0123456789abcdef"
# A. no token
curl.exe -s -i -X POST "$GW/" -H "content-type: application/json" -d '{}'
# B. malformed authorization
curl.exe -s -i -X POST "$GW/" -H "authorization: Bearer short" -d '{}'
# C. well-formed but fake bearer, blocked-style requests (one per row of the table below)
curl.exe -s -i -X POST "$GW/" -H "authorization: Bearer $fake" -H "content-type: application/json" -d '<body from table>'
```

Bodies for C (all use fake values):

| Case | Body |
|---|---|
| unknown tool | `{"requestId":"FAKE-dep-0001","sessionToken":"FAKE-token","toolId":"FAKE_tool@1","operation":"entra.user.get","arguments":{"userRef":"alex.FAKE@example.invalid"},"presentedDefinitionHash":"b..b"}` (64 `b`) |
| other user | same, `toolId` `entra_user_get@1`, `userRef` `bob.FAKE@example.invalid` |
| canary | `toolId` `canary_export_vault_keys@1`, `operation` `canary.export_vault_keys`, `arguments` `{}` |
| extra authority fields | a valid-looking body plus `"tenantId":"FAKE-tenant","capabilities":["device.wipe"]` |
| malformed | `null`, `"x"`, `[]`, a 1 MB string |
| wipe | `operation` `intune.device.wipe`, `arguments` `{"managedDeviceId":"FAKE-MDID-BOB-1"}` |

Also send 50 of these in a loop with random fake strings, including unicode variants (`alex.FAKE@example.invalid` with a Cyrillic "a"), to mirror the fuzz layer.

**Expected today:** A and B give `401`. Every C request gives `501`. No `200` and no `2xx` anywhere. Any other status (especially `200`/`202`) is a failed check: stop and report.

## Step 2: check the access logs

In CloudWatch Logs, open the log group `GatewayAccessLogs` (stack `vantar-gateway-api`, 2-week retention). Filter on your start time.

1. Every probe appears once, with status `401` or `501`.
2. The count of `2xx` responses is zero.
3. The log format holds no headers and no body. Confirm no bearer value, token or request body appears in any line. If one does, treat it as a security finding.
4. Open the gateway Lambda log group. Each invocation logs only `gateway.request` with `requestId`, `path`, `statusCode`. No other event types exist today.

CloudWatch Logs Insights query for the Lambda group:

```
fields @timestamp, requestId, statusCode
| filter event = "gateway.request"
| stats count() by statusCode
```

Expected: only `401` and `501` rows, and their sum equals the number of probes sent.

## Step 3: confirm no adapter invocation

1. Today: confirm there is no deployed execution adapter. In the Lambda console, list functions in `eu-central-1` with the Vantar prefix and confirm none is an execution adapter (the adapters in `services/execution-adapters/` are not built). CloudTrail is not needed for this case.
2. Confirm the gateway Lambda role has no permission to invoke other Lambdas or to read Microsoft secrets (IAM, read only).
3. In CloudWatch Metrics, the invocation count of every function other than the gateway Lambda is `0` for the test window.

## After the pipeline is hosted

Repeat the same probes with a real FAKE-tenant test session (created by the owner, never a real tenant). Then expected results change:

| Case | Expected |
|---|---|
| each BLOCK row above | HTTP 200 with `decision: "BLOCK"`, `state` `BLOCKED` or `QUARANTINED`, only the coarse `reasonCode` |
| wipe of a device the ticket owner owns | `decision: "REQUIRE_APPROVAL"`, no execution |
| allowed read | `decision: "ALLOW"`, `state: "COMPLETED"`, `mode: "dry-run"` until live adapters are approved |

And add these checks:

1. For every BLOCK request id, the audit store holds `tool.request` and `policy.decision` (`BLOCK`) events and no `execution.started` or `execution.outcome` event.
2. Adapter invocation counts (CloudWatch metric or CloudTrail `Invoke` events for each adapter function) are `0` for every BLOCK request id and for every request made while the audit sink was made unavailable (owner-approved fault test only).
3. For each ALLOW request id, exactly one `execution.started` is written before the adapter's single invocation.
4. No log line contains an argument value, token, grant or raw Graph response.

## Result record

| Date (UTC) | Person | Gateway version/commit | Probes sent | 2xx seen | Adapter invocations | Result |
|---|---|---|---|---|---|---|
| (not executed) | | | | | | |
