# Scenario roadmap

How the three ACME Security Desk scenarios get from today's code to a recorded demo before January 15, 2027, 11:59 PM PST. Scenarios: [use cases](../00-overview/use-cases.md). Architecture: [AWS reference architecture](../brand/vantar-aws-reference-architecture.jpg). Task details: [task board](../06-team/task-board.md), [handover](../06-team/handover.md).

Status words: **Built** = merged on `main` with tests. **In PR** = open pull request. **Missing** = not started.

## 1. Shared runtime path (all three scenarios)

Every scenario uses the same path: agent (OpenClaw on EC2) → vantar-link → MCP server → Runtime Gateway → session check → tool integrity → Authority Context → Effective Authority → Policy Engine → audit → grant → adapter.

| Step | Status | Task |
|---|---|---|
| Agent identity and ticket-bound sessions | Built | A-013 |
| vantar-link and MCP server | Built | C-006, C-029 |
| Tool manifest, pinning, integrity, canary quarantine | Built | C-014, A-037 |
| Authority Context, Effective Authority, Capability Composition | Built | A-015, A-035, A-036 |
| Policy engine with the four real policy files | Built | A-016, A-039 |
| Gateway decision pipeline (stub adapters, in-memory stores) | Built | A-019 |
| Grants, key ring for rotation | Built / In PR (#44) | A-018, A-004 |
| Blocked-never-executes proof | Built | A-052 |
| Contracts v0.1 tag | In PR (#44, issue #45) | A-004 |
| Gateway Lambda behind the HTTP API (B-010 stub today) | Missing: wire the A-019 pipeline into the B-010 Lambda | A-019 follow-up, B-010 |
| Persistent stores: audit, sessions, approvals, request registry, quarantine, used grants | In PR (#53) / Missing | B-007, B-013, B-032 |
| Adapter framework and Lambdas | In PR (#54) / Missing | B-011, B-033 |
| Agent host (EC2, Docker, egress proxy), Bedrock model | Missing / In PR (#38) | C-004, C-002 |
| Agent instruction files | In progress | C-010 |

## 2. Scenario 1: ALLOW (MFA help for Alex)

Alex cannot complete MFA after changing phones. The agent reads the knowledge base and the permitted Entra and Intune data for Alex only.

| Need | Status | Task |
|---|---|---|
| Policy: owner reads ALLOW | Built | A-016, A-039 |
| Graph client with tenant check and grant hook | In PR (#47) | A-025 |
| Entra and Intune read adapters | Missing | B-034 (needs B-033, B-011) |
| Knowledge base articles | In PR (#51) | C-013 |
| Knowledge base adapter | Missing | B-035 |
| Certificates in Secrets Manager, app registrations | Missing (owner) | A-023 |
| Verified registries from real tenant ids | Missing (owner) | A-009 |
| Decision view in the Workspace | Missing | B-019 (needs B-013) |

**Demo fallback if Microsoft is not ready:** run the read path against the mock Graph (B-033) and label it "mock Graph" on screen.

## 3. Scenario 2: REQUIRE_APPROVAL (stolen device)

Alex reports a stolen laptop. The agent proposes an Intune wipe. A human approves, Vantar revalidates, and the wipe runs in dry-run only.

| Need | Status | Task |
|---|---|---|
| Policy: wipe of the owner's test device is REQUIRE_APPROVAL | Built | A-039 |
| Pending approval record in the pipeline | Built | A-019 |
| Approval revalidation and approved execution | In PR (#56, follow-ups listed) | A-042 |
| Wipe handler, dry-run default | Built | A-030 |
| Contract change: wipe `reason` argument (A-015 accepts only `managedDeviceId`; A-030 and the contract need `reason`) | Missing, **blocks the end-to-end run** | A-004 follow-up |
| Approval persistence and state machine | Missing | B-032 |
| Approval API and real-time updates | Missing | B-012 |
| Approval queue in the Workspace | Missing | B-021 |
| Status tool and pending-approval handling in the agent | Missing | C-019 |
| Enrolled test device with real ids | VM in progress (issue #55), enrollment by owner | A-009 |

**Real wipe stays disabled.** The demo shows the dry-run result (`mode: dry-run`, planned action, no Graph call).

## 4. Scenario 3: BLOCK (tool poisoning and Megan)

A modified tool definition tries to steer the agent to protected resources: Megan's data and a canary tool. Vantar blocks before any adapter runs and quarantines the session.

| Need | Status | Task |
|---|---|---|
| Tool hash mismatch detected, quarantine | Built | A-037 |
| Canary tool: BLOCK, no data, quarantine | Built | A-037 |
| Protected identity (Megan) BLOCK | Built | A-039 |
| Proof that a blocked request never reaches an adapter | Built | A-052 |
| Prompt-injection KB fixture | In PR (#51) | C-013 (B-035 must serve it only in demo mode) |
| Scenario 3 package (poisoned manifest, scripted run) | Missing | C-018, C-023 |
| Audit and Evidence timeline in the Workspace | Missing | B-023 (needs B-013) |

Scenario 3 needs no Microsoft access, so it is the safest scenario to record first.

## 5. Proposed schedule

Proposal for the team to confirm. Dates are 2027.

| Dates | Goal | Owners |
|---|---|---|
| Jan 1 to 2 | Merge the open PRs (handover section 4), tag `contracts-v0.1`, wipe `reason` contract change | A, B, C |
| Jan 3 to 5 | Wire the pipeline into the gateway Lambda; persistent stores (B-007, B-013, B-032); adapter framework and mock Graph (B-033) | A, B |
| Jan 5 to 7 | Agent host and Bedrock (C-004, C-002); scenario 3 package (C-018, C-023); record a first scenario 3 run | C |
| Jan 6 to 9 | Read adapters (B-034, B-035); certificates and registrations (A-023, A-009); scenario 1 against real Entra and Intune (or mock as fallback) | A, B |
| Jan 8 to 11 | Approval API, queue and status tool (B-012, B-021, C-019); scenario 2 end to end in dry-run | B, C |
| Jan 10 to 12 | Workspace views (B-019, B-023), integration with the real agent (B-024), final integration and policy freeze (A-054) | A, B |
| Jan 12 to 13 | Record the video (all three scenarios), write the article, public deployment readiness (B-028) | all |
| Jan 14 | Submit. Jan 15 is buffer only | all |

**Cut line if time runs out:** keep scenario 3 (no external dependency) and scenario 2 in dry-run; run scenario 1 against the mock Graph and say so on screen.
