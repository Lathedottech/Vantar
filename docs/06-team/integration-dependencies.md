# Integration Dependencies

Status: draft v0.3 (after MVP scope reduction and workload rebalancing). Essential cross-team dependencies only. Each team's file is the source of truth for its own tasks: [Team A](team-a-tasks.md), [Team B](team-b-tasks.md), [Team C](team-c-tasks.md). Scope and workload: [scope-summary](scope-summary.md). Milestones: [integration-plan](integration-plan.md). Review rules: [pr-review-guidelines](pr-review-guidelines.md).

## 1. Rules

- A defines and owns the security and runtime contracts, the policy semantics and the security acceptance criteria. B and C implement to them and do not change them. A change goes through a `contract-change` issue that A approves.
- A-004 (execution authorization, approval and audit contracts) is approved before any adapter work: B-033, B-034, B-035 and A-030.
- Delegated implementation of security-critical code is reviewed by A against the criteria in [team-a-tasks](team-a-tasks.md) section 5.
- A provider task is done, or its contract is approved, before the consumer starts. A consumer may start earlier against a stub named in its task.

## 2. Provided to other teams

| # | Provider | What | Consumers |
|---|---|---|---|
| 1 | A-003 | Core schemas and gateway and MCP contract | B-007, B-010, C-006, C-014, C-029 |
| 2 | A-004 | Execution authorization, approval and audit contracts, `contracts-v0.1` | B-007, B-011, B-013, B-032, B-033 |
| 3 | A-013 | Agent token and ticket-bound session service | C-006, B-017 |
| 4 | C-014 | Tool manifest (names, schemas, classes) | A-019, A-037 |
| 5 | A-019 with B-010 | Working gateway pipeline and hosted endpoint | C-009 |
| 6 | B-033 | Adapter framework and mock Graph | A-030, A-052, B-034, B-035 |
| 7 | A-025, A-015 | Graph authentication module, Authority Context and resolver | B-034 |
| 8 | A-037, A-039 | Pinning, tool-integrity, canary, VIP and destructive policies | C-015, C-018, C-030 |
| 9 | B-032 | Approval persistence and state machine | A-042, C-019 |
| 10 | A-042 | Approval semantics, revalidation, approved execution | B-024, C-022 |
| 11 | B-034, B-035, A-030 | Adapters | C-021, C-022, A-034 |
| 12 | B-013 | Audit persistence and reader | B-019, B-023, C-020 |

## 3. Needs from B and C

| # | Provider | What | Consumer |
|---|---|---|---|
| 13 | B-003 | Region and plan answer | C-002, C-004 |
| 14 | B-007, B-011 | Tables, KMS key, models, adapter infrastructure | A-013, A-018, A-023 |
| 15 | C-002 | Knowledge Base source decision | B-035 |
| 16 | C-001 | OpenClaw findings | A-003 |
| 17 | C-004 | Host and egress controls | A-022 |
| 18 | C-025, B-028 | End-to-end suite, public deployment | A-054 |
| 19 | A-054 | Final review | C-031 |
| 20 | B-028 | Public Workspace and demo accounts | C-026 |
| 21 | C runs from C-009 onward | Real agent events | B-019, B-024 |

## 4. Dependency diagram

```mermaid
flowchart LR
    subgraph TA[Team A: architecture, decisions, security]
        A3[A-003 core and gateway contracts]
        A4[A-004 authorization, approval, audit contracts]
        A13[A-013 identity and sessions]
        A15[A-015 context and resolution]
        A16[A-016 policy core]
        A19[A-019 decision pipeline]
        A25[A-025 Graph auth and hooks]
        A30[A-030 wipe handler]
        A37[A-037 pinning, integrity, canary]
        A39[A-039 VIP and destructive policies]
        A42[A-042 approval semantics]
        A52[A-052 blocked-never-executes proof]
        A54[A-054 final review]
    end
    subgraph TB[Team B: backend, AWS, Workspace]
        B3[B-003 plan and region]
        B7[B-007 models, tables, KMS]
        B10[B-010 gateway hosting]
        B13[B-013 audit persistence]
        B32[B-032 approval persistence]
        B33[B-033 adapter framework]
        B34[B-034 read adapters]
        B35[B-035 KB adapter]
        B24[B-024 Workspace integration]
        B28[B-028 public deployment]
    end
    subgraph TC[Team C: agent runtime, MCP]
        C1[C-001 OpenClaw spike]
        C2[C-002 Bedrock and KB source]
        C4[C-004 host and egress]
        C6[C-006 vantar-link]
        C14[C-014 tool definitions]
        C29[C-029 MCP surface]
        C9[C-009 first mediated call]
        C15[C-015 scenario 3 mechanics]
        C19[C-019 status and pending]
        C25[C-025 end-to-end suite]
        C30[C-030 protocol and attack tests]
        C31[C-031 article]
    end
    A3 --> A4 & A13 & C14 & C29 & B7 & B10
    C1 -.-> A3
    A4 --> B7 & B32 & B33 & B13
    A13 --> A15 --> A16 --> A19
    C14 --> A19
    C14 --> A37
    A13 --> C6
    B3 --> C2 & C4
    C2 --> B35
    A19 --> C9
    B10 --> C9
    C29 --> C9
    C6 --> C9
    B33 --> B34 & B35 & A30
    A25 --> B34
    A37 --> C15
    A39 --> C15
    A37 --> C30
    C29 --> C30
    B32 --> A42
    B32 --> C19
    C29 --> C19
    A42 --> B24
    C9 --> C15
    C15 --> C25
    C19 --> C25
    B34 --> C25
    A19 --> A52
    B33 --> A52
    A52 --> A54
    C25 --> A54
    B24 --> B28
    B28 --> A54
    A54 --> C31
```

## 5. Parallel work

| Group | Tasks that can run together |
|---|---|
| Start now (no dependencies) | A-001, A-002, A-003, A-009, A-056, B-001, B-003, B-005, B-029, C-001 |
| After core contracts | A-004, A-007, A-013 with B-004, B-010 and C-014, C-029 |
| Build-out against contracts | A-015, A-016, A-018, A-019 with B-007, B-013, B-033 and C-002, C-004, C-006, C-007 |
| Microsoft work | A-023, A-025, A-030 with B-011, B-034, B-035 and C-009, C-010, C-013 |
| Enforcement and scenarios | A-035, A-036, A-037, A-039 with B-032, B-012 and C-015, C-019 |
| Workspace screens | B-016, B-019, B-021, B-023 in parallel with A-042 and C-019 once the audit reader and approval API exist (screens can start earlier against mock data) |
| Tests and submission | A-052 with C-030, C-021, C-022, C-023, B-028, B-029, B-030 until the end-to-end run and final review |

## 6. Tasks that can block another team

| Task | Blocks | Why |
|---|---|---|
| A-003, A-004 | B-007, B-010, B-011, B-013, B-032, B-033, C-006, C-014, C-029 | Everyone builds to the contracts |
| A-009 | A-023 to A-031, C-022 | Intune license and test device decide live versus dry-run |
| B-003 | C-002, C-004, B-004 | Region, Free Tier question and budget |
| C-014 | A-019, A-037 | Pipeline and pinning need the tool manifest |
| B-007, B-010, B-011, B-033 | A-013, A-018, A-023, A-030, C-009 | Tables, hosting and framework |
| A-013, A-019 | C-006, C-009 | The agent needs sessions and a gateway |
| B-032 | A-042, C-019 | Approval store |
| C-001 | A-003, C-006 to C-010 | OpenClaw MCP and credential behavior |

## 7. First tasks to execute

1. **A-003** Core and gateway contracts. Unblocks both other teams.
2. **A-009** Microsoft tenant verification. External dependency with the longest uncertainty.
3. **B-003** Amplify plan, region and budget. Settles the Free Tier question and unblocks Bedrock and EC2.
4. **C-001** OpenClaw feasibility spike. Settles the MCP and credential assumptions in the contracts.
5. **B-001** Repository, CI and forbidden-path checks. Enables reviews, the board and security checks.

B-005 (Amplify Skill evidence), B-029 (verify the official rules) and A-056 (set the security criteria for delegated work) start alongside them.
