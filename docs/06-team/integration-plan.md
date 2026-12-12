# Integration Plan

Status: draft v0.2. The official submission deadline is January 15, 2027, 11:59 PM PST. Each member's available hours are still unknown, so the plan uses ordered gates. Internal target dates and a capacity check are in [hackathon-timeline](../07-submission/hackathon-timeline.md). Tasks are in the team files ([A](team-a-tasks.md), [B](team-b-tasks.md), [C](team-c-tasks.md)). Cross-team dependencies: [integration-dependencies](integration-dependencies.md). Phases: [task-board](task-board.md).

## 1. Milestones

A milestone is complete only when its criteria are verified by the named verifier, not by the person who built the part. Criteria are objective: each can be checked by running something or inspecting a record.

| Milestone | Name | Objective acceptance criteria | Main tasks | Verifier |
|---|---|---|---|---|
| M1 | Repository and contracts approved | `contracts-v0.1` tagged. B and C have reviewed the contracts they consume. Decision log lists every open decision with an owner. Requirements table maps every INV. CI runs on a pull request. Amplify plan question answered. | A-001, A-002, A-003, A-004, A-007, B-001, B-003, B-029 | A |
| M2 | OpenClaw can submit a tool request to Vantar | The real `Claw-SD-01` calls `ticket_get` through `vantar-link` and the gateway. The request is authenticated and bound to a session. An audit request event exists. The OpenClaw container holds no Vantar or Microsoft credential. | C-004, C-006, C-007, C-009, C-010, C-014, C-029, A-013, A-019, B-010 | A |
| M3 | Vantar returns a real ALLOW or BLOCK decision | In-scope `kb_search` and `entra_user_get` for Alex return `ALLOW` and an out-of-scope user returns `BLOCK` `TICKET_SCOPE`. Decisions come from the Policy Engine with reasons. The audit shows request, evaluation and decision. A counting stub shows zero adapter calls for `BLOCK`. | A-013, A-015, A-016, A-019, C-014, C-029, B-007 | A |
| M4 | A permitted request executes through a controlled adapter | An `ALLOW` produces a signed grant. The adapter verifies it and acts. Execution start and outcome events exist. The adapter refuses an invocation with no or a forged grant. | A-018, A-025, B-033, B-011, B-013, B-035 or a stub adapter | A |
| M5 | Microsoft Entra and Intune reads work in the authorized test environment | Live reads for Alex (user, authentication methods, device list) succeed through adapters with field allowlists. No read for Megan occurs. Credentials exist only in Secrets Manager. If Intune is unavailable, the decision to use dry-run wipe is recorded. | A-009, A-023, A-025, A-034, B-011, B-034 | A |
| M6 | REQUIRE_APPROVAL works asynchronously and revalidates | A wipe request returns `PENDING_APPROVAL` within a set time bound. The approval appears in the Workspace or a test client in real time. After approval, the context is revalidated and the action executes once (live on the test device or labeled dry-run). Replay, unauthorized approver and policy-change tests pass (SEC-07 to SEC-10). | A-030, A-039, A-042, B-032, B-012, B-013, C-019 | A |
| M7 | MCP poisoning is blocked before execution | A modified tool definition returns `BLOCK` `TOOL_INTEGRITY` with quarantine per policy, and zero adapter calls. The audit holds both hashes. A request for Megan returns `BLOCK` `TICKET_SCOPE`, with no data returned. The canary variant, if included, blocks and alarms. | A-037, A-039, C-015, C-030, C-018 (optional) | A |
| M8 | Workspace displays live decisions and audit evidence | The deployed Workspace shows decisions from a real agent run within seconds, the approval queue in real time, and the six-category timeline for a request. A viewer cannot approve. | B-016, B-019, B-021, B-023, B-024 | B, A for authorization |
| M9 | All three scenarios pass end to end | The automated suite passes all three scenarios from a clean state, three runs in a row. Security regression SEC-01 to SEC-16 pass. Reports match audit evidence. | C-021, C-022, C-023, C-025, C-030, A-052 | A, C |
| M10 | Public deployment and submission ready | Requirements R1 to R8 verified against the official rules. Public URL works in a clean browser with demo accounts. Demo video is under three minutes. Article is at least 500 words. README has no placeholders. Amplify Skill evidence is complete. One category tag chosen. | B-005, B-028, B-029, C-026, A-054, C-031 | A, B |

### Phase to milestone map

| Phase | Milestones it contributes to |
|---|---|
| 0 Engineering foundation | M1 |
| 1 Core runtime foundation | M1, M3 |
| 2 Agent runtime integration | M2 |
| 3 Microsoft integrations | M4, M5 |
| 4 Advanced authority enforcement | M7 |
| 5 Human Approval and audit | M6 |
| 6 Workspace and integration | M8 |
| 7 Testing and hackathon submission | M9, M10 |

## 2. Scenario readiness

| Scenario | Earliest runnable | Fully live |
|---|---|---|
| 1 Normal MFA Support (`ALLOW`) | M3 (stub adapters) | M5 |
| 2 Stolen Device (`REQUIRE_APPROVAL`) | M2 (pending state) | M6 |
| 3 MCP Tool Poisoning and Unauthorized Access (`BLOCK`) | M3 (unauthorized access) | M7 |

## 3. Integration rules

- Trunk-based. Short branches, `main` is deployable, Amplify deploys from `main`.
- Contract first. A producer and its consumer agree on the contract before building. Changes use `contract-change`, which A owns. Consumers rebuild against a new version within one working day.
- Stubs before real parts. Each side tests against a stub of the other until the milestone that connects them.
- One judged environment: `main` plus the one agent host. Developer sandboxes use `ampx sandbox` without EC2.
- Review effort follows risk, see [pr-review-guidelines](pr-review-guidelines.md). No change needs review by all three members.
- Scenario data is reset by script, never by hand edits in a console.

## 4. Daily integration checklist

Whoever opens the day runs it in about 10 minutes and updates the task statuses.

1. `main` builds and CI is green.
2. The public URL loads and sign-in works for each role (once deployed).
3. The gateway rejects a request with no token and a request with a revoked token (once deployed).
4. The contract version in use by A, B and C is the same.
5. The scenario run for the current milestone passes or its failure is recorded.
6. The agent host is up only if needed today.
7. From the agent container, Microsoft hosts and the metadata service are unreachable (once the sandbox exists).
8. The secret scan is clean.
9. Tasks marked `BLOCKED` name their missing dependency. Anything blocked over half a day goes to A.
10. AWS Budgets and Amplify allowance notifications show no surprise.
11. Tomorrow's three most important tasks per person are named.

## 5. Definition of Done

Each team file has its own Definition of Done. Common to all: acceptance criteria checked, merged to `main` through the review class in [pr-review-guidelines](pr-review-guidelines.md), relevant tests pass in CI, no secrets, related documents updated, and no unimplemented feature described as done.

## 6. Workload and ownership review

Computed from the three team files (S=0.5, M=1.5, L=3.5 person-days, an assumption to calibrate in week one). Details and task lists: [scope-summary](scope-summary.md).

| Team | Before (tasks / days) | MVP now (tasks / days) | Share of MVP | Optional and deferred days |
|---|---|---|---|---|
| A | 55 / 84.5 | 24 / 56 | 38.5% | 1.5 |
| B | 31 / 37.5 | 23 / 45.5 | 31% | 5.5 |
| C | 28 / 34 | 20 / 44 | 30% | 2.5 |
| Total | 114 / 156 | 67 / 145.5 | 100% | 9.5 |

What changed: architecture and implementation ownership were separated. B now implements audit persistence, approval persistence and state machine, the adapter framework, the Entra and Intune read adapters, the Knowledge Base adapter and CI checks. C now implements the MCP server surface, tool definitions, protocol and attack tests and the status tool. A keeps contracts, policy semantics, the decision pipeline, grants, the Graph authentication module, the wipe handler, approval semantics and revalidation, tool pinning and quarantine, the blocked-never-executes proof, and the security acceptance criteria and review (A-056).

Remaining findings:
- **A is still the largest share.** About 56 days remain with A because the core decision path and the security review are A's. Scope is the lever if A's capacity is short: [descope order](#7-descope-order).
- **Schedule driver.** The critical path is about 30.5 person-days and its first five links are A tasks. B and C can build against contracts and stubs while A completes the core.
- **Review load on A.** Delegated security-critical work (B-007, B-011, B-013, B-032, B-033 to B-035, C-004, C-006, C-007, C-014, C-029, C-030) all needs A's review. A-056 budgets about 3.5 days. Small pull requests and criteria written in advance keep this bounded.
- **Boundary risk.** Adapters are implemented by B. They must stay free of authorization logic. A-025 provides the grant hook, B-033 tests the refusal paths and A-052 proves blocked requests never reach an adapter.

Unclear or boundary areas, with the assignment made in the task files:
- Ticket data model: in the A-003 contract and the B-007 models. Seeded by C scenario packages.
- Audit writer: contract and vectors by A (A-004), implementation by B (B-013).
- Approval: rules and revalidation by A (A-042), persistence and API by B (B-032, B-012).
- Tool definitions: authored by C (C-014), classified and approved by A, pinned by A (A-037).
- Egress allowlist and OpenClaw tool policy: C edits, A approves.

Security-critical dependencies: A-004, A-018, A-025, A-037, A-042, B-007, B-011, B-032, B-033, C-004, C-007.

External dependencies: Microsoft Intune license, enrolled test device and admin consent (A-009, A-023). Amplify Free Tier scope and hackathon rules (B-003, B-029). Bedrock model access (C-002). OpenClaw MCP behavior (C-001). User approval for every `needs-approval` task.

## 7. Descope order

If time runs short, cut in this order. Optional and deferred tasks are already outside the MVP.

1. B-025 landing page, reduced to one section.
2. A-036 composition, kept to one rule, then cut and not claimed.
3. B-015 alarms beyond the minimum, B-030 AWS documentation as built.
4. A-031 live wipe stays optional, keep the dry-run wipe.
5. C-028 runbook reduced to a checklist.

Never cut: INV-01, INV-02, INV-06, tool integrity, approval binding and revalidation, the audit trail, the public URL, the article, the demo, and the three canonical scenarios end to end.
## 8. Risk register

| ID | Risk | Likelihood | Impact | Owner | Mitigation | Trigger |
|---|---|---|---|---|---|---|
| R1 | Team A remains the largest share (about 56 of 145.5 MVP days) | Medium | High | A | Rebalanced ownership, A-056 review budget, descope order, P0 first | M3 slips or more than two A tasks in progress |
| R2 | No Intune license or enrolled test device (U1, U2) | Medium | High | A | A-009 first. Dry-run wipe, labeled as simulated | A-009 result |
| R3 | OpenClaw cannot act as the required MCP client or resume after pending | Medium | High | C | C-001 spike first. Thin wrapper outside the authority path as fallback | C-001 result |
| R4 | Amplify Free Tier does not cover the Gen 2 backend as assumed, or the site pauses at its allowance | Medium | High | B | B-003 first. Monitor notifications. Static fallback page | Allowance at 80 percent |
| R5 | Contract drift between teams | Medium | High | A | Contracts as the only source, CI schema checks, `contract-change` | Failing schema test |
| R6 | An agent-side path to Microsoft appears | Low | Critical | A | B-001 checks, A-022, egress allowlist reviews by A | Any hit in checks |
| R7 | Model nondeterminism breaks demo scenarios | High | Medium | C | Seeded tasks, fixed prompts, low temperature, three-in-a-row rule, recorded fallback | Failed repeat run |
| R8 | AWS cost overrun (EC2 left running, Bedrock tokens, CloudWatch, public API abuse) | Medium | Medium | B | Budgets alert (B-003), stop instance outside work (C-028), token caps, reserved concurrency, short log retention | Budget alert |
| R9 | B's learning curve on IAM and AppSync delays infrastructure | Medium | Medium | B | Pair sessions, A reviews IAM, small first deploys, B-006 notes | A B task takes twice its size |
| R10 | Live wipe on the wrong device | Low | Critical | A | Registry-only eligibility, owner check, revalidation, explicit sign-off for live mode | Any registry change |
| R11 | Secrets leaked in repository, image or logs | Low | High | B | Secret scan in CI (B-001), `.env.example` only, log hygiene tests | Scan alert |
| R12 | Approver identity weakness in the demo (shared or long-lived accounts) | Medium | Medium | B | Per-role Cognito users, short-lived judge accounts (B-004) | Account review |
| R13 | Agent host down during judging | Medium | High | C | C-028 runbook, pre-judging check, recorded demo as backup | Health check fail |
| R14 | Unresolved decisions block work | Medium | Medium | A | Decision log (A-001) with owners and gates, daily check | Decision past its gate |
| R15 | Submission rules misread or deadline missed | Medium | High | B | B-029 early, checklist reviewed by all, deadline recorded when known | Checklist gap |
| R16 | Amplify Skill evidence missing or unacceptable | Medium | High | B | B-005 starts early, evidence captured at the time, accepted format verified | Evidence not started by M2 |
| R17 | User approval delays for cloud and tenant tasks | Medium | Medium | A | Batch `needs-approval` requests, list them at the start of each phase | Task waiting over a day |
| R18 | A becomes the review bottleneck for delegated security-critical work | Medium | High | A | Criteria written before work (A-056), small pull requests, review by risk class, A reviews only security-critical paths | Review waiting over one working day |
| R19 | Authorization logic leaks into adapters or delegated code | Low | Critical | A | A-025 grant hook, B-033 refusal tests, A-052 blocked-never-executes proof, B-001 forbidden-path checks | Any adapter that reads policy or authority packages |
