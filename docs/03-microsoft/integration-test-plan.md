# Real Microsoft Integration Test Plan

Status: draft v0.1, 2026-12-15. A plan, not results. No real test has run. Until a run against a verified tenant passes, nothing in this repository claims real Microsoft integration. Related: [test-environment-requirements](test-environment-requirements.md), [testing-strategy](../05-engineering/testing-strategy.md), [use-cases](../00-overview/use-cases.md).

## 1. Four suites

| Suite | Runs where | Data | Counts as real Microsoft proof |
|---|---|---|---|
| Unit | Every PR, CI | Local deterministic logic. `FAKE-` ids allowed. | No |
| Contract | Every PR, CI | Schemas, policy files, fact compatibility with `policies/schema/policy.schema.json` | No |
| Integration (real) | Manually, trusted machine | Real Entra, Graph and Intune from the test tenant | **Yes, only when it runs and passes** |
| Security | Unit and contract parts in CI. Real parts manual. | Spoofing, tenant isolation, fail-closed | Real parts only |

Today A-015 (PR #7) and A-013 are unit tests only. They use `FAKE-` ids and make no Microsoft call. They test the logic, not the integration.

## 2. Skipping must be visible

- Real tests run only when `VANTAR_TEST_MICROSOFT_ENABLED=true` and every required name in `.env.example` is set. Otherwise each test is reported **SKIPPED: no Microsoft configuration**, with the list of missing names.
- A run with skipped tests exits with a distinct non-success status and prints `0 real Microsoft tests passed`. A skip is never a pass.
- CI never runs them. CI has no tenant credentials.
- A real-test report states tenant id (masked), date, who ran it, test ids and results. It is stored outside git.
- A guard refuses to run if any configured id starts with `FAKE-`.

## 3. Real integration tests

Task ids are existing ones. No new task was created. Tests are to be written under the owning task.

### Entra ID (owner A, adapters B-034, auth A-025)

| Id | Test | Expected |
|---|---|---|
| IT-E1 | Resolve Alex by UPN and by object id through Graph | Both return the same verified member user in the test tenant |
| IT-E2 | Resolve Megan | Verified user. Registry marks her protected. Vantar returns `BLOCK` `TICKET_SCOPE` for Alex's ticket. |
| IT-E3 | Token tenant equals `VANTAR_TENANT_ID` | Match, otherwise stop |
| IT-E4 | Ticket owner mapping: ticket requester ids equal the verified Graph ids | Exact match |
| IT-E5 | Malformed, empty, oversized, unknown and ambiguous user references | Rejected, no Graph call for malformed |
| IT-E6 | Guest or foreign-tenant reference | Rejected |
| IT-E7 | Graph `403`, `429`, `5xx` and timeout | Fail closed. `429` honors `Retry-After`. |

### Intune (owner A, adapters B-034, wipe handler A-030, A-031)

| Id | Test | Expected |
|---|---|---|
| IT-I1 | Resolve the test device by real `managedDeviceId` | Returns the expected owner, compliance and enrollment |
| IT-I2 | Device `userId` equals Alex's verified object id | Ownership true |
| IT-I3 | Device is in the test-device registry | Eligibility true, independent of ownership |
| IT-I4 | A device not in the registry (second device, or a changed id) | Not eligible, wipe `BLOCK` `TARGET_NOT_ELIGIBLE` |
| IT-I5 | Eligible device owned by someone else | Ownership false, `BLOCK` |
| IT-I6 | Unknown or malformed device id, Graph failure | Fail closed |

### Vantar Authority Context (owner A, A-015, A-016)

| Id | Test | Expected |
|---|---|---|
| IT-C1 | Build the context from verified Microsoft data | Facts match the policy schema's field paths |
| IT-C2 | Agent-supplied identity, tenant id, capabilities or policy version | Ignored or rejected. Context unchanged. |
| IT-C3 | Same input twice | Identical context and decision (deterministic) |
| IT-C4 | Audit record for each decision | Request, evaluation and decision events exist ([api-contracts](../05-engineering/api-contracts.md) section 7) |

### Wipe safety

| Id | Test | Expected |
|---|---|---|
| IT-W1 | Wipe request authorization only: request, `REQUIRE_APPROVAL`, bound approval, revalidation, grant issued | Complete flow, **no call to the wipe endpoint** (dry-run mode) |
| IT-W2 | Wipe on production or unlisted device | `BLOCK` before any Graph call |
| IT-W3 | Live wipe on the dedicated test device | **Not part of the default plan.** Only with written team sign-off for that device, after IT-W1 passes, and only if A-031 is approved. Result is "accepted by Intune", not "wiped". |

Authorization of a wipe and execution of a wipe are separate steps, tested separately.

## 4. Security tests

| Test | Suite | Real data needed |
|---|---|---|
| Identity spoofing: agent supplies Alex's or Megan's ids, a tenant id or capabilities | Unit and contract, real repeat (IT-C2) | Real repeat only |
| Cross-user access (SEC-03) and VIP access (SEC-04), every variant | Unit now (A-015). Real repeat IT-E2, IT-E5, IT-E6 | Yes for the real repeat |
| Tenant isolation | IT-E3, IT-E6 | Yes |
| Unauthorized device (SEC-07 path) | IT-I4, IT-I5, IT-W2 | Yes |
| Fail closed | IT-E7, IT-I6 | Yes |

## 5. Task mapping (existing ids)

| Work | Task |
|---|---|
| Verify tenant, users, device, license | A-009 |
| App registrations, consent, credentials | A-023 |
| Graph authentication module | A-025 |
| Entra and Intune read adapters and mock tests | B-034, B-033 |
| Authority Context and registries | A-015 |
| Policy Engine | A-016 |
| Wipe handler (dry-run, live) | A-030, A-031 |
| Live Microsoft verification run | A-034 |
| End-to-end scenarios against real tenant | C-021, C-022, C-023, C-025 |

## 6. Order

1. A-009 gives verified ids. 2. A-023 and A-025 give working Graph access. 3. B-034 reads. 4. IT-E and IT-I run through A-034. 5. IT-C and IT-W1 run after A-016 exists. 6. IT-W3 only with sign-off.

## 7. Gaps (no task invented)

- Registry seeding from verified output: D-070.
- `tenantId` in the contracts: shared-contract change after A-003 and A-004, described in [test-environment-requirements](test-environment-requirements.md) section 6.
- Approver identity in Entra: D-072.
