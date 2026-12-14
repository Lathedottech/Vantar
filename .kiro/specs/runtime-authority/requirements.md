# Vantar Requirements

Status: draft v0.1 (task A-002). Requirement ids are stable. Each requirement traces to security invariants (INV, [trust-boundaries](../../../docs/01-architecture/trust-boundaries.md)), ADRs, use cases ([use-cases](../../../docs/00-overview/use-cases.md)), tests and tasks. Reverse indexes: [traceability](../../../docs/05-engineering/traceability.md).

A requirement states what the system shall do. A requirement is `verified` only when its test exists and passes. Today none is, because nothing is implemented.

Verification column: `SEC-nn` are the security regression cases in the [testing strategy](../../../docs/05-engineering/testing-strategy.md), `UC0n-ACm` are acceptance criteria in the use-cases document.

## Gateway

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-GW-001 | All protected actions requested by the agent shall pass through the Runtime Gateway. The agent shall have no alternative execution route. | INV-02, ADR-0002 | SEC-07, SEC-11, SEC-12 | A-019, C-029, B-001 |
| REQ-GW-002 | The gateway shall return a decision for every request. Errors, timeouts and missing or unverifiable fields shall produce BLOCK. | INV-10, ADR-0004 | SEC-14 | A-019, A-052 |
| REQ-GW-003 | A request that needs approval shall return PENDING_APPROVAL immediately and shall not hold the HTTP request open. | AWS reference architecture section 4, UC-02 | UC02-AC1 | C-029, A-042 |
| REQ-GW-004 | Agent-facing results shall use coarse reason codes. They shall not reveal protected-identity status, policy internals or data about other users. | INV-09, UC-03 | SEC-04, SEC-16 | A-003, C-029 |
| REQ-GW-005 | Every tool call shall be validated against the approved strict schema. Unknown tools and unknown fields shall be rejected before any pipeline call. | INV-07, ADR-0005 | SEC-05 | C-029, C-014, A-037 |
| REQ-GW-006 | Every request to the public endpoint shall be authenticated, throttled and logged without tokens or argument values. | INV-10, INV-11 | SEC-01, SEC-16 | B-010, A-013 |

## Identity

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-ID-001 | Agent tokens shall be stored only as hashes and shall be revocable. Missing, unknown, revoked, disabled and expired tokens shall be rejected. | INV-10 | SEC-01, SEC-02 | A-013 |
| REQ-ID-002 | A session token shall be bound to one agent and one ticket, short-lived, and unusable for another ticket. The caller shall not choose the ticket. | mcp-integration section 2 | SEC-02, UC01-AC1 | A-013, C-006 |
| REQ-ID-003 | The delegated identity shall be resolved by Vantar. Identity fields supplied by the model shall be ignored. | INV-03 | UC01-AC1 | A-015, A-013 |

## Authority

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-AU-001 | An Authority Context shall be built server-side for every request with all required fields. Unverifiable fields shall produce BLOCK. | runtime-authority-model section 2 | SEC-14 | A-015 |
| REQ-AU-002 | Effective Authority shall be computed for each request and recorded in the decision as operation and resource pairs. | Product thesis, UC-01 | UC01-AC2 | A-035 |
| REQ-AU-003 | Capability Composition shall be evaluated for at least one rule and shall be able to raise a decision but never lower it. | runtime-authority-model section 6 | A-036 property test | A-036 |

## Policy

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-PO-001 | Decisions shall be deterministic: the same Authority Context and policy version give the same decision. Precedence shall be BLOCK, then REQUIRE_APPROVAL, then ALLOW. With no matching allow rule the decision shall be BLOCK. | INV-10, ADR-0004 | SEC-14, A-016 tests | A-016 |
| REQ-PO-002 | Model output, SKILL.md and agent AGENTS.md shall not be inputs to any decision. | INV-03, INV-08, ADR-0004 | SEC-13 | A-016, B-001 |
| REQ-PO-003 | Only the ticket owner shall be an allowed target. Comparison shall be exact. No Microsoft call shall be needed to refuse another user. | ticket-ownership policy, UC-03 | SEC-03, UC01-AC4 | A-016, A-015 |
| REQ-PO-004 | A protected identity shall always receive BLOCK for the agent in the MVP, with the same response as any other non-owner. | vip-protection policy, UC-03 | SEC-04, UC03-AC3 | A-039, A-015 |
| REQ-PO-005 | Destructive operations shall return at least REQUIRE_APPROVAL, and BLOCK when the target is not an eligible test device or is owned by someone else. | destructive-actions policy, UC-02 | SEC-07, UC02-AC7 | A-039, A-015 |

## Tool integrity

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-TI-001 | Tool definitions shall be untrusted until approved and pinned by SHA-256. A mismatch shall produce BLOCK with TOOL_INTEGRITY and both hashes in the audit. | INV-07, ADR-0005, UC-03 | SEC-05, SEC-06, UC03-AC1 | A-037, C-014 |
| REQ-TI-002 | A tampered or canary tool shall be quarantined according to policy, and later calls to the quarantined target shall be blocked. | UC-03, decision U11 | UC03-AC2 | A-037 |
| REQ-TI-003 | A canary tool shall be synthetic, hold no credential and call no backend. A call shall be blocked and recorded as a high-severity suspicious-activity signal. The record shall not state compromise as a conclusion. | UC-03 | UC03-AC4 | A-037, C-018 |

## Approval

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-AP-001 | An approval shall be bound to request, operation, target, argument digest and policy version. It shall be single use, expiring, and expiry shall be checked on read. | INV-04, ADR-0006, UC-02 | SEC-09, UC02-AC3 | B-032, A-042 |
| REQ-AP-002 | Only a user in the Approver role shall resolve an approval. The requester, the agent and a Viewer shall not. | INV-04, UC-02 | SEC-08, UC02-AC4 | B-032, B-012 |
| REQ-AP-003 | After approval and before execution the context and policy shall be revalidated. A BLOCK result shall discard the approval. | INV-05, ADR-0006 | SEC-10, UC02-AC6 | A-042 |
| REQ-AP-004 | A new approval shall appear in the Workspace in real time. | UC-02 | UC02-AC5 | B-012, B-021 |

## Execution

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-EX-001 | Microsoft credentials shall exist only behind Execution Adapters. The agent shall hold none and shall have no network route to Microsoft APIs or adapters. | INV-01, ADR-0003 | SEC-11, UC02-AC7 | A-023, A-022, C-004, C-007, B-011 |
| REQ-EX-002 | An adapter shall act only on a valid, signed, single-use grant bound to request, operation, target and parameters digest. Adapters shall contain no authorization logic. | INV-06, ADR-0002 | SEC-07, SEC-12 | A-018, A-025, B-033 |
| REQ-EX-003 | A BLOCK decision, or a request without an approved grant, shall never reach an adapter. | INV-06 | SEC-12, UC03-AC5 | A-052, A-019 |
| REQ-EX-004 | Adapter results shall be minimized by field allowlist and post-filtered to the ticket owner. | INV-09, UC-01 | SEC-16, UC01-AC3 | B-034 |
| REQ-EX-005 | The wipe shall run only on a registry test device, with parameters fixed by policy, the attempt recorded before the call, one execution per request, no resend after a timeout, and dry-run output labeled. | UC-02, intune-integration section 4 | UC02-AC7, UC02-AC8 | A-030, A-031 |
| REQ-EX-006 | Graph access shall use app-only certificate authentication with exactly the permissions in the permissions matrix, and shall honor Retry-After. | permissions-matrix, entra-graph-integration | A-025 tests | A-023, A-025 |

## Audit

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-AD-001 | Every request shall produce events in six categories, ordered by sequence with a per-request hash chain. The audit store shall be append-only by IAM and shall not be described as immutable. | INV-11 | SEC-15, UC01-AC6 | B-013, A-004 |
| REQ-AD-002 | A failed audit write before execution shall produce BLOCK. A failed outcome write shall be retried and shall raise an AUDIT_GAP alarm. | INV-10, INV-11 | SEC-15 | B-013 |
| REQ-AD-003 | Logs and events shall contain no secrets, tokens or argument values. | INV-09 | SEC-16 | B-013, B-010 |
| REQ-AD-004 | The Workspace shall show decisions with reasons and the ordered evidence timeline for a request. | UC-01, UC-02, UC-03 | UC02-AC9, UC03-AC6 | B-019, B-023 |

## Agent runtime

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-AG-001 | The agent host shall use IMDSv2 with hop limit 1, no inbound rules, an egress allowlist limited to the model host, and no Docker socket. | INV-01, deployment-architecture section 2 | SEC-11 | C-004, A-022 |
| REQ-AG-002 | Only approved Vantar tools shall be exposed to the agent. Built-in execution, file, web and plugin tools shall be denied. | INV-02, agent-harness-design | C-025 negative tests | C-007 |
| REQ-AG-003 | The agent shall report only evidenced results, shall label dry runs as simulated, and shall not claim an MFA reset or completed wipe without evidence. | UC-01, UC-02 | UC01-AC5, UC02-AC8 | C-010, C-019 |

## Workspace

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-WS-001 | The Workspace shall be public on AWS Amplify Gen 2, with Cognito groups Admin, Approver and Viewer and self sign-up off. Roles shall be enforced by the API. | Hackathon requirement, ADR-0007 | B-028 checks | B-004, B-016 |
| REQ-WS-002 | The UI shall not compute or alter decisions. Agent, ticket and tool text shall render as plain text. | INV-03, INV-09 | B-016 test | B-016, B-019 |

## Non-functional

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| REQ-NF-001 | No secret shall be committed to the repository, written to logs or included in a front-end bundle. A secret scan shall run in CI. | coding-standards section 8 | SEC-16 | B-001 |
| REQ-NF-002 | Contracts shall be versioned and schema-validated. Changes shall go through a contract-change issue approved by Team A. | api-contracts section 6 | Fixtures validate | A-003, A-004 |

## Hackathon

| Id | Requirement | Source | Verification | Tasks |
|---|---|---|---|---|
| R | Q | - | H | K |
| H | c | k | a | t |
| T | e |   | s | u |
| h | c | k | a | t |
| S | b | m | i | s |
| B | 0 | 0 | 5 | , |

Status of every requirement: `NOT_STARTED` (no implementation, no passing test).

