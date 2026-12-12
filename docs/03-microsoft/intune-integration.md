# Intune Integration

Status: draft v0.1. Design only. No device has been looked up and none is assumed to exist (U2).

## 1. Prerequisites and licensing

- Microsoft states that the Graph API for Intune requires an active Intune license for the tenant. Whether the ACME tenant has one is unresolved (U1). If it does not, Intune operations are unavailable and the Intune scenarios cannot run live.
- Fallback proposal, to be approved: the `intune` adapter supports `EXECUTION_MODE=dry-run`. It validates everything, writes audit, and returns a clearly labeled simulated result without calling Graph. Default is `dry-run`. `live` is enabled per deployment and only for registry-listed test devices. A dry-run result must never be presented as a real wipe.
- Do not assume any other Intune capability (for example specific device types or compliance features) is available in the Developer tenant.

## 2. Device lookup and `managedDeviceId` resolution

Wipe takes the Intune `managedDevice.id`. This is not the Entra device object ID and not `azureADDeviceId`. The model never supplies an identifier that Vantar trusts. The control plane resolves it.

```mermaid
flowchart TD
    A[Agent asks: devices for the ticket user] --> B[Gateway: target user = ticket requester only]
    B --> C[intune adapter: list devices for that user]
    C --> D[Post-filter in adapter:<br/>userId or userPrincipalName must equal requester]
    D --> E{Devices found}
    E -- none --> F[Return empty result]
    E -- one or more --> G[Return minimized list with managedDeviceId handles]
    G --> H[Agent proposes wipe with chosen managedDeviceId]
    H --> I[Gateway resolves target attributes:<br/>owner, OS, in eligible-device registry]
    I --> J{Owner equals requester<br/>and device in registry}
    J -- no --> K[BLOCK]
    J -- yes --> L[REQUIRE_APPROVAL]
```

Lookup methods, in order of preference. Which one works in this tenant is unverified (U7), so the adapter must be tested first.
1. `GET /users/{userId}/managedDevices`, using the requester's object ID. This relationship is expected in Graph but I did not retrieve its documentation.
2. `GET /deviceManagement/managedDevices` with `$filter` on a property documented as filterable. The managedDevice resource documents `$filter` for properties such as `complianceState`, `enrolledDateTime` and `lastSyncDateTime`. It does not document a filter on `userPrincipalName` or `userId`.
3. Unfiltered list with server-side selection in the adapter. Allowed only for a small tenant and with `$select`, because it reads other users' device records inside the adapter. The adapter discards them before returning.

Regardless of the method, the adapter applies a post-condition: it returns only records whose owner equals the requester. A lookup bug cannot then leak another user's device.

If a user has several devices, the agent receives the list and must pick one. The approver sees the device name, model, OS and serial number before approving, so the choice is confirmed by a human.

## 3. Operations

| Operation | Graph request | Class | Returned to the agent |
|---|---|---|---|
| `intune.device.list` | See section 2 | Read | `id` (as `managedDeviceId`), `deviceName`, `operatingSystem`, `osVersion`, `complianceState`, `lastSyncDateTime`, `enrolledDateTime`, `managedDeviceOwnerType` |
| `intune.device.get` | `GET /deviceManagement/managedDevices/{managedDeviceId}` | Read | Same fields |
| `intune.device.wipe` | `POST /deviceManagement/managedDevices/{managedDeviceId}/wipe` | Destructive | Status only: `ACCEPTED` or error code |

Fields never returned to the agent: `activationLockBypassCode`, `remoteAssistanceSessionUrl`, `imei`, `meid`, `iccid`, `phoneNumber`, `wiFiMacAddress`, `serialNumber`, `emailAddress`. The approver view may include `serialNumber` and `model`.

Wipe facts from Microsoft documentation:
- Success returns `204 No Content`. That means Intune accepted the request, not that the device is wiped.
- The body can carry `keepEnrollmentData`, `keepUserData`, `macOsUnlockCode`, `obliterationBehavior` and `persistEsimDataPlan`.
- The managedDevice resource exposes `deviceActionResults` (action name, state, timestamps). After a wipe, the adapter reads it to report progress. The exact result values on a real device are not assumed here.

## 4. Wipe safety design (scenario 2)

Preconditions, all enforced before the adapter calls Graph. Any failure is `BLOCK`.
1. Target is in the test-device registry by `managedDeviceId`.
2. Device owner equals the ticket requester.
3. Operation parameters come from policy. The agent supplies only the device. Parameter values are an unresolved decision (U8) and are part of the approval digest.
4. Approval exists, is bound to this request, unexpired and unconsumed.
5. Revalidation after approval: the control plane re-reads the device (`intune.device.get`), re-checks owner and registry membership, re-evaluates policy.
6. Idempotency: one execution per `requestId`. The adapter records the attempt before calling Graph. If the outcome is unknown after a timeout, it reads `deviceActionResults` and does not blindly resend the wipe.

Never wiped: any device not in the registry, including all production devices.

## 5. Adapter shape

Recommended split (decision U10): one handler for reads with `vantar-acme-intune-read`, and a separate handler for `intune.device.wipe` with `vantar-acme-intune-wipe`. This keeps the wipe credential out of every read invocation. It adds one Lambda to the three adapters in the AWS design, and the AWS documents should be amended if the team accepts it.

The generic adapter contract, error handling and throttling behavior are in [data-flow](data-flow.md).
