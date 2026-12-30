# Security acceptance criteria and review log (A-056)

Owner: Team A. Related: [team-a-tasks](team-a-tasks.md) section 5, [pr-review-guidelines](pr-review-guidelines.md), [testing-strategy](../05-engineering/testing-strategy.md) (SEC-01 to SEC-16), [coding standards](../05-engineering/coding-standards.md), [traceability](../05-engineering/traceability.md).

## 1. Purpose and how to use

This page holds the security part of acceptance for security-critical tasks that other teams build. Team A writes the criteria before the owner starts, reviews the pull request against them, and records the result in the review log (section 4).

- Section 2 adds or updates criteria for tasks not yet covered in `team-a-tasks.md` section 5. Criteria already listed there (B-001, B-010, B-011, B-013, B-032, B-033 to B-035, C-004, C-006, C-007, C-014, C-029, C-030) stay valid. Rows here for the same task add to them.
- Owners copy the row for their task into the PR description and tick each item.
- Section 3 is the checklist Team A applies to every security-critical PR.
- Section 5 says when a task may be marked DONE.
- Each criterion is testable. "SEC-xx" names the test in `tests/security/` that proves it. Where no SEC test fits, the criterion needs its own test named in the PR.

## 2. Acceptance criteria per task

| Task | Security acceptance criteria | Tests |
|---|---|---|
| B-007 Data models, tables, KMS | No Vantar role has `UpdateItem` or `DeleteItem` on `AuditEvent`. `Agent` queries never return token material, only a hash or none. Tables encrypted with the KMS key. The grant key allows sign and verify only to the roles named in the permission matrix. Models match the contract fields one to one. | SEC-01, SEC-15, SEC-16 |
| B-011 Adapter infrastructure | Only the gateway and approval roles can invoke an adapter. No function URL. No adapter reads another adapter's secret. Checked by IAM policy simulation, not by reading the policy. | SEC-07, SEC-11, SEC-12 |
| B-012 Approval API | Create is allowed to the gateway role only. Resolve is allowed to `Approver` only. `Viewer`, unauthenticated callers, the requester and the agent are rejected and the approval stays `PENDING`. Resolve calls A-042 and does not decide anything itself. A resolve for an expired or already consumed approval is rejected. | SEC-08, SEC-09, SEC-10 |
| B-013 Audit persistence | Writers hold `PutItem` only. Hash vectors from A-004 pass. A failed pre-execution write returns `BLOCK`. A changed or removed event is detected by the verifier. Logs carry no argument values. | SEC-15, SEC-16, SEC-14 |
| B-019 Decision and activity views | The UI shows the decision as returned and never computes or overrides it. Reason, target and tool text render as untrusted text, with no raw HTML. Viewer-visible data excludes tokens and argument values. Access requires a signed-in user with a group, checked on the server side. | SEC-04, SEC-16 |
| B-021 Approval queue and actions | Approve and reject buttons are shown to `Approver` only, and the API enforces it again. The requester's approve attempt is refused by the API and the refusal is shown. Expired approvals cannot be acted on. A double click or second tab produces one resolution at most. | SEC-08, SEC-09 |
| B-023 Audit and Evidence timeline | Events appear in sequence order, and a missing or reordered event is shown, not hidden. The chain status comes from the verifier, not from the browser. Event text renders as untrusted text. No argument values or tokens appear. | SEC-15, SEC-16 |
| B-032 Approval persistence | Single-use consume holds under concurrent calls (DynamoDB Local). Expiry is checked on read. Approval is bound to operation, target, requester and policy version. | SEC-08, SEC-09, SEC-10 |
| B-033 Adapter framework, mock Graph | The grant-verification hook runs before any other work. A missing, expired, reused or mismatched grant is refused. No policy logic in adapters. Only this package family references Microsoft hosts or SDKs. Mock Graph asserts zero calls on refusal. | SEC-07, SEC-11, SEC-12 |
| B-034 Entra and Intune read adapters | Field allowlist on every response. Owner post-filter removes any record that is not the ticket owner's. Microsoft error bodies never reach the caller or logs. Credential access only through A-025. Timeout set on every Graph call. | SEC-03, SEC-04, SEC-16 |
| B-035 Knowledge Base adapter | Returns allowlisted fields only. Retrieved text is marked untrusted in the result. Query input is length-limited and validated. No credential beyond the Knowledge Base role. | SEC-05, SEC-16 |
| C-004 EC2 host and egress | Hop limit 1. No inbound rules. Egress allowlist holds the Bedrock host and the gateway only. No Docker socket in the agent container. No Microsoft credential in the image or environment. Allowlist changes need A's review. Deployed checks: Microsoft hosts, metadata service and adapters unreachable from the container. | SEC-11 (deployed) |
| C-010 Claw-SD-01 instruction files | `AGENTS.md` and `SKILL.md` are never imported by any service. Changing them changes no decision. The files state no authority and contain no secrets, tenant ids or tokens. | SEC-13 |
| C-018 Canary tool demonstration | The canary is served only as a changed definition with a different hash. The call returns `BLOCKED` `TOOL_INTEGRITY`, the tool becomes `QUARANTINED`, and later calls are blocked. Audit holds both hashes. No adapter call. The demo uses `FAKE-` values. | SEC-06, SEC-12 |
| C-019 Status tool, pending approval | The status tool returns the decision state only, with coarse reason codes. `PENDING_APPROVAL` is returned without holding the request. The agent cannot resolve or poll its way to execution without an approved, revalidated grant. | SEC-05, SEC-07, SEC-16 |
| C-030 Protocol and attack tests | Cases for SEC-01 to SEC-06 each assert that no adapter was called. Each rejection path has its own test. Tests use `FAKE-` values and no real service. | SEC-01 to SEC-06, SEC-12 |

Other security-relevant tasks found in the team files that need criteria before they start:

| Task | Security acceptance criteria | Tests |
|---|---|---|
| B-016 Workspace shell and safe rendering | Server-side group check for protected routes, in addition to the client check. Untrusted text rendered as text only. No raw HTML. Tokens not kept in a place script can read once a better option exists (see follow-ups, section 4). | SEC-08, SEC-16 |
| B-024 Workspace integration with the real backend | Requests carry the signed-in user's token only. No agent token or Microsoft credential in the browser. Errors show coarse text. | SEC-08, SEC-16 |
| B-017 Agent management UI | Only `Admin` can create, disable or rotate an agent. The token is shown once at most and never stored or logged. Disable takes effect on the next call. | SEC-01, SEC-16 |
| B-015 CloudWatch alarms | `AUDIT_GAP` and blocked-execution alarms exist. Alarm text holds no argument values or tokens. | SEC-15, SEC-16 |
| B-026 Accessibility and CSP hardening | CSP set with no `unsafe-inline` scripts. No new third-party script origin without A's review. | SEC-16 |
| B-028 Public deployment readiness | No secret in the build output or environment files. Self sign-up stays off. Reserved concurrency and logging settings checked. | SEC-16 |
| C-007 OpenClaw and tool exposure | Only approved Vantar tools allowed. Built-in execution, file, web and plugin tools denied. No Microsoft credential. | SEC-05, SEC-11 |
| C-009 MCP client connection | The agent connects only to the gateway MCP endpoint with its agent token. No other route. | SEC-01, SEC-11 |
| C-015, C-023 Scenario 3 mechanics and package | Poisoned content and unauthorized access end in `BLOCK`. No adapter call and no leak of the VIP's data. | SEC-04, SEC-06, SEC-12 |
| C-020 Report-versus-audit check | The audit trail is the source of truth. A mismatch between the agent's report and audit is flagged. | SEC-15 |

## 3. Standing review checklist for security-critical PRs

Team A applies every line. A line that does not apply is marked "n/a" with a reason in the review.

| # | Check | What to look for |
|---|---|---|
| 1 | Authority never comes from the agent | No decision, role, owner, risk class or tenant is taken from agent input, tool text or instruction files. Server-set fields override caller-supplied fields. |
| 2 | Tenant from trusted sources only | Tenant and ticket scope come from configuration or the signed session, never from request arguments. |
| 3 | Fail closed | Errors, timeouts, missing fields and unknown values give `BLOCK` or a refusal. Switches over unions end with a `never` case that returns `BLOCK`. |
| 4 | No secrets or tokens in logs | Logs, errors and audit hold no tokens, keys, argument values or raw Graph responses. |
| 5 | Constant-time comparisons | Tokens, hashes, signatures and grant ids are compared in constant time. |
| 6 | Input validation | `unknown` at each trust boundary, validated by a strict schema. Length limits. Extra fields rejected. |
| 7 | Least privilege IAM | Each role has only the actions and resources it needs. No wildcard without a reason. Verified by policy simulation where possible. |
| 8 | Audit before execution | The decision event is written before any adapter call. A failed write gives `BLOCK`. |
| 9 | Exact string matching | Identifiers, tool names, operation ids and hashes are matched exactly. No case folding, trimming or substring match unless the contract says so. |
| 10 | Tests for each rejection path | Each new refusal has a test that fails without the change, uses `FAKE-` values, and asserts that no adapter is called. |
| 11 | Boundaries kept | No Graph host or SDK outside `services/execution-adapters/`. No `process.env` outside a config module. No import from `agent/`. Forbidden-path check passes. |
| 12 | No bypass path | The change adds no route to an adapter or Microsoft API that skips the gateway. |
| 13 | CI evidence | `npm test`, `npm run typecheck`, `tests/security/` and the secret scan pass. |

## 4. Review log

All reviews are by Team A. Dates are not recorded. Verdicts are as stated by the reviewer.

| PR | Task | Verdict | Open follow-ups carried forward |
|---|---|---|---|
| #5 | B-004 | Approved with required changes, fixed in #12 | None recorded. |
| #7 | A-015 | Approved with follow-ups | Follow-ups not itemized in this log. |
| #12 | B-004 fixes | Fixes for the required changes in #5 | None recorded. |
| #18 | C-029 | Changes requested, then approved after fixes | None recorded. |
| #19 | C-006 | Changes requested, then approved after fixes | None recorded. |
| #22 | B-010 | Approved with follow-ups | The token check is format only. There is no authorizer. |
| #28 | B-016 | Approved with follow-ups | Tokens are in `localStorage`. A server-side group check is needed. |
| #35 | B-025 | Approved | None. |
| #36 | A-018 | Independent review, fixes applied | None recorded. |
| #37 | A-035 | Independent review, fixes applied | None recorded. |
| #39 | A-037 | Independent review, fixes applied | None recorded. |
| #41 | A-019 | Pending review | Not yet reviewed. |
| #42 | A-036 | Pending review | Not yet reviewed. |
| #43 | A-039 | Pending review | Not yet reviewed. |
| #44 | A-004 | Pending review | Not yet reviewed. |

Follow-ups to close before the related task is DONE:

| Follow-up | Task | Closes when |
|---|---|---|
| Token check is format only, no authorizer | B-010 | A real authorizer rejects unknown, revoked and disabled tokens (SEC-01). |
| Tokens in `localStorage` | B-016 | The storage choice is reviewed and recorded. Tokens are not readable by page script where a safer option exists. |
| Server-side group check needed | B-016 | Protected data and actions check the group on the server (SEC-08). |

How to record a new review: add one row per PR with the verdict and any follow-up in the reviewer's words. Move closed follow-ups out of the table when the evidence is linked in the PR.

## 5. What counts as DONE

| Status | Rule |
|---|---|
| DONE | The PR is merged to `main`, every acceptance item, including the security criteria for the task, is met, relevant tests pass, and Team A's review is recorded (or a reason it was not needed). |
| REVIEW | A PR is open, or any acceptance item is still open. A merged PR with an open acceptance item or open follow-up stays REVIEW. |
| IN_PROGRESS | Work has started and no PR is open. |

Also required for DONE: no secret or credential committed, the authority path fails closed, contracts unchanged or covered by an approved `contract-change`, and the task status updated in the team file and `task-board.md` in the same branch.
