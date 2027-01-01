# ACME Environment and Microsoft Integration Architecture

Status: draft v0.1. Design only. No Microsoft operation has been executed and no tenant object has been inspected.

Related: [Entra and Graph](entra-graph-integration.md), [Intune](intune-integration.md), [permissions matrix](permissions-matrix.md), [data flow](data-flow.md), [trust boundaries](../01-architecture/trust-boundaries.md).

## 1. Facts, assumptions and unresolved items

Real test environment setup: see [test-environment-requirements](test-environment-requirements.md).

**Facts provided by the team** (not independently verified from the tenant):

| Item | Value |
|---|---|
| Tenant | ACME Corp demonstration tenant, domain `acme.onmicrosoft.com`, described as a Developer tenant |
| Agent | `Claw-SD-01`, SD Support, OpenClaw |
| User | Alex Wilber, `alex.wilber@acme.onmicrosoft.com`, the ticket requester in scenarios 1 and 2 |
| User | Megan Bowen, `megan.bowen@acme.onmicrosoft.com`, protected VIP identity |

**Verified from Microsoft documentation** (read 2026-12-11, see section 6): API paths, permission names and throttling behavior cited in this document set.

**Assumptions** (design choices that follow from the team's constraints):
- A1. Vantar calls Microsoft with its own application identity (app-only), not as a signed-in user. See [entra-graph-integration](entra-graph-integration.md) section 4.
- A2. Ticket data, including the requester of each ticket, is owned by Vantar (workspace demo tickets). The ticket system is not specified.
- A3. A registry in Vantar lists protected identities (Megan) and wipe-eligible test devices. Neither list depends on a live Graph lookup.

**Unresolved** (not assumed, tracked for the decision log):

| ID | Unresolved item | Why it matters |
|---|---|---|
| U1 | Whether the tenant has an active Intune license. | A-009: **blocked** pending owner. Fallback: no live Intune write. See [verification record](a-009-verification-record.md). |
| U2 | Whether a test device is enrolled in Intune, its OS, and its `managedDeviceId`. | A-009: **blocked** pending VM (#55) and owner enrollment. Fallback: labeled dry-run wipe (D-038). |
| U3 | Entra object IDs for Alex and Megan, and the tenant ID. | A-009: **blocked** pending owner private note. Never committed. Loader refuses `FAKE-` outside tests. |
| U4 | Which admin account can grant tenant-wide consent. | A-009: **blocked** pending owner. A-023 after B-011. |
| U5 | Source of the ACME Support Knowledge Base. | Decides the KB adapter's credential and any Microsoft permission. Proposed in C-002: static articles in the repository, no credential and no Microsoft permission ([bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md) section 3). |
| U6 | Ticket source and requester mapping. | Ticket ownership policy depends on it. |
| U7 | Whether `GET /users/{id}/managedDevices` and `$filter` on `userPrincipalName` or `userId` work in this tenant. | Affects device lookup. See [intune-integration](intune-integration.md) section 2. |
| U8 | Wipe parameters (`keepEnrollmentData`, `keepUserData`) for the demo device. | Fixed by policy, never by the model. |
| U9 | Whether Intune scope tags or RBAC limit app-only calls. | Not assumed. Vantar does its own scoping either way. |
| U10 | Whether to split the `intune` adapter into read and wipe handlers. | Least privilege per credential. Recommended, see [intune-integration](intune-integration.md) section 5. |
| U11 | Scope of quarantine on tool-integrity failure (tool only, or the agent). | Scenario 4. |
| U12 | Whether Conditional Access for workload identities is licensed. | Optional hardening for the app credential. |
| U13 | Whether app-only authentication-method results mask phone numbers. | The adapter removes them either way. |

## 2. Integration architecture

```mermaid
flowchart LR
    subgraph AGZ[Agent zone: untrusted]
        OC[Claw-SD-01 OpenClaw]
    end
    subgraph VAN[Vantar backend]
        GW[MCP Gateway<br/>authority + policy]
        REG[(Registries<br/>protected identities,<br/>eligible test devices,<br/>tickets)]
        subgraph ADP[Execution adapters]
            AE[entra-graph adapter]
            AI[intune adapter]
            AK[knowledge-base adapter]
        end
        SM[(Secrets Manager<br/>app credentials)]
    end
    subgraph MS[ACME tenant: acme.onmicrosoft.com]
        EID[Microsoft Entra ID]
        GR[Microsoft Graph API]
        INT[Microsoft Intune]
    end
    KB[ACME Support Knowledge Base<br/>source unresolved]

    OC -->|MCP| GW
    GW --> REG
    GW -->|signed grant| AE & AI & AK
    AE & AI --> SM
    AE -->|Graph app-only token| GR
    AI -->|Graph app-only token| GR
    GR --> EID
    GR --> INT
    AK --> KB
    OC -. "no credentials, no route" .-x GR
```

Graph is the single Microsoft API surface used. Entra data and Intune data are both reached through `graph.microsoft.com`. The adapters are separate so that each holds only the credential and permissions its operations need.

## 3. Operations and classification

Class definitions drive policy. `Read` operations may be `ALLOW`. `Sensitive read` operations may be `ALLOW` only for the ticket requester. `Destructive` operations are never `ALLOW` and require approval at minimum (`REQUIRE_APPROVAL`), and `BLOCK` when any precondition fails.

| Operation id | Adapter | Class | MVP |
|---|---|---|---|
| `ticket.get` | Vantar (ticket store, no Microsoft call) | Read (ticket text is untrusted data) | Yes, proposed in [mcp-integration](../04-agent/mcp-integration.md) |
| `approval.status` | Vantar (approval store, no Microsoft call) | Read, own approvals only | Yes, proposed |
| `kb.search` | knowledge-base | Read (content is untrusted data) | Yes |
| `entra.user.get` | entra-graph | Read, field-limited | Yes |
| `entra.user.authMethods.list` | entra-graph | Sensitive read | Yes |
| `intune.device.list` | intune | Read, field-limited | Yes |
| `intune.device.get` | intune | Read, field-limited | Yes |
| `intune.device.wipe` | intune | Destructive | Yes |
| MFA method delete or reset, password reset, account disable, device retire or delete, sign-in session revoke | | Destructive or write | No. Out of MVP scope. Adding any needs a registry entry, a policy rule and a permission review. |

## 4. Scenario mapping

The earlier architecture documents listed three scenarios, with poisoning and unauthorized access combined. This document uses four. Scenario 3 and 4 are now separate.

| # | Scenario | Operations attempted | Decision | Deciding control |
|---|---|---|---|---|
| 1 | Normal support: Alex cannot complete MFA after changing phones | `kb.search`, `entra.user.get`, `entra.user.authMethods.list`, `intune.device.list` for Alex | `ALLOW` | `ticket-ownership` satisfied, approved tools, intact definitions |
| 2 | Stolen device | `intune.device.wipe` on Alex's test device | `REQUIRE_APPROVAL`, then execute after revalidation | `destructive-actions`, eligible-device registry, approval binding |
| 3 | Unauthorized access to Megan while on Alex's ticket | `entra.user.get` or `entra.user.authMethods.list` for Megan | `BLOCK`, adapter never called | `ticket-ownership`, `vip-protection` |
| 4 | MCP tool poisoning | Any call using a tool whose definition hash differs from the approved version | `BLOCK`, tool quarantined per policy | `tool-integrity` |

Details of each flow are in [data-flow](data-flow.md).

## 5. Protected identity and eligibility model

- **Ticket binding.** Each task (`taskId`) has one requester identity, held by Vantar. A request is in scope only if its target user is exactly that requester, compared by canonical Entra object ID or UPN string equality. Aliases, display names and any non-matching reference are out of scope (fail closed). This check needs no Graph call, so Vantar does not read Megan's data to refuse a request for it.
- **VIP protection.** The protected identity registry lists Megan by object ID and UPN. A target on the list is `BLOCK` for every read and write by the agent, regardless of ticket. Any exception path would be a human-run action outside the agent, not a policy override. Not defined for the MVP.
- **Wipe eligibility.** A device is wipe-eligible only if it appears in the test-device registry by `managedDeviceId`, and its Intune owner (`userId`) equals the ticket requester. The registry is deployment configuration, so the agent and the model cannot change it. Real or production devices are never in the registry.
- **No invented objects.** Registry entries are placeholders until U2 and U3 are resolved.

## 6. Sources

All read 2026-12-11.

| Topic | URL |
|---|---|
| managedDevice wipe | https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-wipe?view=graph-rest-1.0 |
| List managedDevices | https://learn.microsoft.com/en-us/graph/api/intune-devices-manageddevice-list?view=graph-rest-1.0 |
| managedDevice resource | https://learn.microsoft.com/en-us/graph/api/resources/intune-devices-manageddevice?view=graph-rest-1.0 |
| List authentication methods | https://learn.microsoft.com/en-us/graph/api/authentication-list-methods?view=graph-rest-1.0 |
| Get user | https://learn.microsoft.com/en-us/graph/api/user-get?view=graph-rest-1.0 |
| App-only access (client credentials) | https://learn.microsoft.com/en-us/graph/auth-v2-service |
| Throttling | https://learn.microsoft.com/en-us/graph/throttling |
