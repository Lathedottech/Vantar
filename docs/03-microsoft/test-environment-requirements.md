# Real Microsoft Test Environment: Requirements

Status: draft v0.1, 2026-12-15. Planning only. No Microsoft tenant, user, device or credential was created, read or changed to write this document. Nothing here is verified against a real tenant. Related: [tenant-setup-guide](tenant-setup-guide.md), [graph-intune-permissions](graph-intune-permissions.md), [integration-test-plan](integration-test-plan.md), [acme-environment-architecture](acme-environment-architecture.md).

The docs folder for Microsoft material is `docs/03-microsoft/`. The requested `docs/05-microsoft/` was not created, because `05` is already the engineering folder.

## 1. Audit of the current state (2026-12-15)

Real Microsoft data is used nowhere yet. Everything below runs on placeholders or does not exist.

| Component | Uses `FAKE-` ids | Ready for real data | Missing for real Microsoft |
|---|---|---|---|
| Contracts (`packages/contracts`) | Yes, in test fixtures only | Schemas accept GUID object ids and UPNs (Id pattern) | No `tenantId` field anywhere. Needed for tenant checks (section 6). |
| Agent identity (A-013, merged) | Test helpers only | Yes. Takes identity from the ticket record, not from the agent. | Ticket records come from a fixture source. A real ticket store with verified requester ids is not built (B-007 holds the model). |
| Authority Context builder (A-015, merged) | `fixtures/registries.json` in tests | Yes. Pure exact-match logic over registries, no network. | Owner-filled local env through `registryDataFromEnv` (A-009). |
| Policy files (A-007, PR #3 merged) | None | Yes. Rules read facts, not ids. | None |
| Policy Engine (A-016) | Not built | n/a | n/a |
| Graph authentication (A-025), registrations (A-023) | Not built | Designed in [entra-graph-integration](entra-graph-integration.md) | Real app registrations and consent need the tenant (A-009) |
| Entra and Intune read adapters (B-034) | Not built | Designed in [intune-integration](intune-integration.md) | Everything |
| Wipe handler (A-030, A-031) | Not built | Dry-run first by design | Real device and license |
| Tenant verification (A-009) | Verification record without secrets; loader rejects `FAKE-` outside tests | Ready for owner-filled local env | Live ids and enrollment (issue #55) |

Findings:
1. **A-015 supports real identity data without redesign.** It compares ids by exact string, never trusts the agent, and makes no Microsoft call. A real UPN, object id (GUID) and managed device id pass its input patterns. What changes is the data source of the registries, and the contract gains a tenant field.
2. **Contract change needed:** add `tenantId` to the delegated identity and to resolved target attributes, so cross-tenant references can be rejected explicitly. This is a shared-contract change (Team A approval, `contract-change` issue). Not made here.
3. **Request-time resolution stays offline by design.** Per the architecture, ownership checks at request time compare against server-held, previously verified records and make no Graph call (REQ-PO-003). Real Graph resolution happens when the requester and registries are verified and loaded (A-009, A-015 loaders), and again inside the read adapters (B-034, which post-filter by owner).
4. **Registry seeding (D-070) is implemented.** `loadRegistryData(..., "verified")` and `registryDataFromEnv` refuse `FAKE-` values. Real ids are supplied by the owner in local env, never in git. Public record: [a-009-verification-record](a-009-verification-record.md).
5. **Before A-016 and later integration tasks proceed safely:** accept A-015 (PR #7), approve the `tenantId` contract change, complete A-009 with real ids, and keep all real values out of the repository (section 5).

## 2. Tenant requirements

All to be provisioned manually by the team. Nothing is created automatically.

| Requirement | Detail |
|---|---|
| Tenant | A dedicated Microsoft 365 or Entra test tenant. Never a production tenant. The ACME demonstration tenant `acme.onmicrosoft.com` is the intended one. Whether it is dedicated and what it includes is unverified (A-009). |
| Tenant ID | The directory (tenant) GUID, read from the Entra admin center. |
| Licensing | An active Intune license in the tenant. Microsoft states the Graph API for Intune requires it. Whether ACME has one is open (D-042). Do not assume a Developer tenant includes it. |
| Users | The three identities in section 3, as real member accounts of the tenant. |
| Device | One dedicated test device (section 4), enrolled in Intune. |
| App registrations | Three single-tenant registrations with certificate credentials: `vantar-acme-entra-read`, `vantar-acme-intune-read`, `vantar-acme-intune-wipe` ([entra-graph-integration](entra-graph-integration.md) section 2). |
| Permissions and consent | Application permissions in [graph-intune-permissions](graph-intune-permissions.md). Admin consent by an account allowed to grant it (open, D-045). |
| Isolation | Test users and the device carry no production data. The tenant holds no real personal data of staff. |

## 3. Test identities

Do not create these automatically. A person provisions them, then records the real values locally (never in git).

| Identity | Role in tests | Where it lives | Real values to record |
|---|---|---|---|
| Alex Wilber | Ticket owner and normal support user | Entra member user | UPN, object id |
| Megan Bowen | Protected VIP identity, always blocked for the agent | Entra member user | UPN, object id |
| Tier-3 Security Lead | Human approver | Workspace (Cognito) user in the `Approver` group. Whether it also needs an Entra account is open (D-065, D-072). | Cognito username. Entra object id only if used for audit mapping. |

Mapping to Entra values: read the user in the Entra admin center (or a read-only Graph call by the tenant admin) and copy `userPrincipalName` and `id`. Vantar must then load those exact strings into its registries. The names `alex.wilber@acme.onmicrosoft.com` and `megan.bowen@acme.onmicrosoft.com` are given by the project, and are not verified until A-009.

Also needed for negative tests: one reference that belongs to another tenant (a guest or external account, or a UPN from a different tenant domain). Optional, to be decided by the team.

## 4. Test device

| Property | Requirement |
|---|---|
| Intune `managedDeviceId` | The real value from Intune (`id` of the managedDevice). Not the Entra device id and not `azureADDeviceId`. |
| Entra device id | The real `azureADDeviceId`, recorded for cross-checks. |
| Owner | Alex Wilber (`userId` equals Alex's object id). |
| Enrollment | Enrolled and checked in recently. Record the enrollment state and `lastSyncDateTime`. |
| Compliance | Record `complianceState`. |
| Test-only | Marked as a test device in the test-device registry and named so (`ACME-LT-884` is a demonstration name that may not exist). Confirmed not a production device by a named person. |
| Second device (negative test) | A different enrolled device that is not in the registry, to prove it is refused. Optional. |

If no device can be enrolled, the wipe path stays a labeled dry run (D-023). Real device ids are never invented, and a dry run is never reported as a real wipe.

## 5. Security and privacy

- Commit no tenant id, object id, UPN of a real person, device id, token, certificate or secret. Real values go in local untracked files, a GitHub environment secret store, or Secrets Manager.
- `.env.example` holds names only. The gitignore already excludes `.env*` and key files.
- Use test accounts that are not real staff. Avoid personal data in device names.
- Credentials: certificate private keys only in Secrets Manager ([entra-graph-integration](entra-graph-integration.md) section 6). A client secret is a fallback and must also live only in Secrets Manager. It is never an environment variable value.
- CI never receives tenant credentials. Real integration tests run manually from a trusted machine ([testing-strategy](../05-engineering/testing-strategy.md) section 8).
- Least privilege: read permissions for reads, the wipe permission only on the wipe registration. No `ReadWrite` or directory-wide permission.

## 6. Contract and design changes required (not made here)

| Change | Why | Owner and task |
|---|---|---|
| Add `tenantId` to `DelegatedIdentity` and to target attributes in the contract schemas | Reject cross-tenant references explicitly and record the tenant in evidence | A, shared contract (follows A-003 and A-004) |
| Add a verified-source marker (`verifiedAt`, `source`) to registry entries | Show that registry ids came from verified Graph data, not placeholders | A, A-015 |
| Registry loader that rejects any `FAKE-` value in a real-environment run | Stop placeholders being used as if real | A, A-015 |
| Registry seeding step from A-009's verified output | Close the gap in section 1 finding 4 | Decision D-070 |

## 7. Configuration names

Names only. No values are provided or generated. Existing project names are kept: the project uses the `VANTAR_` prefix ([coding-standards](../05-engineering/coding-standards.md) section 7).

| Requested name | Name used | Notes |
|---|---|---|
| `MICROSOFT_TENANT_ID` | `VANTAR_TENANT_ID` | Exists in `.env.example`. Not a secret. |
| `MICROSOFT_CLIENT_ID` | `VANTAR_ENTRA_CLIENT_ID`, `VANTAR_INTUNE_READ_CLIENT_ID`, `VANTAR_INTUNE_WIPE_CLIENT_ID` | One per registration. Not secrets. |
| `MICROSOFT_CLIENT_SECRET` | `VANTAR_ENTRA_SECRET_ARN`, `VANTAR_INTUNE_READ_SECRET_ARN`, `VANTAR_INTUNE_WIPE_SECRET_ARN` | The secret or certificate key is read from Secrets Manager by ARN. The value is never in an environment variable. |
| `MICROSOFT_TEST_USER_ALEX_OBJECT_ID` | `VANTAR_TEST_ALEX_OBJECT_ID` (plus `VANTAR_TEST_ALEX_UPN`) | Test-only. |
| `MICROSOFT_TEST_USER_MEGAN_OBJECT_ID` | `VANTAR_TEST_MEGAN_OBJECT_ID` (plus `VANTAR_TEST_MEGAN_UPN`) | Test-only. |
| `MICROSOFT_TEST_DEVICE_MANAGED_ID` | `VANTAR_TEST_DEVICE_MANAGED_ID` (plus `VANTAR_TEST_DEVICE_AAD_ID`, `VANTAR_TEST_DEVICE_OWNER_OBJECT_ID`) | Test-only. |
| none | `VANTAR_TEST_UNLISTED_DEVICE_MANAGED_ID`, `VANTAR_TEST_FOREIGN_TENANT_USER_UPN`, `VANTAR_TEST_APPROVER_USERNAME`, `VANTAR_TEST_MICROSOFT_ENABLED` | Negative tests, approver account, and the explicit switch that turns real integration tests on. |

## 8. What the team must provision manually

1. Confirm the tenant and its licenses (A-009).
2. Create or confirm the three identities and record their real ids locally.
3. Enroll one dedicated test device and record its ids.
4. Create the three app registrations and grant admin consent (A-023).
5. Store each certificate private key in Secrets Manager (A-023).
6. Fill the local test configuration. Never commit it.
