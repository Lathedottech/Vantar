# Team C: Agentic Runtime

Owner: **Team Member C**, Agentic Builder and Agent Runtime Engineer. This file is the source of truth for Team C's tasks. Version 0.3 (MVP scope reduction and workload rebalancing). Scope summary: [scope-summary](scope-summary.md). Coordination: [integration-dependencies](integration-dependencies.md). Review rules: [pr-review-guidelines](pr-review-guidelines.md). Design: [OpenClaw architecture](../04-agent/openclaw-architecture.md), [harness design](../04-agent/agent-harness-design.md), [MCP integration](../04-agent/mcp-integration.md).

## 1. Mission

Run a real OpenClaw agent, `Claw-SD-01`, in an isolated Docker runtime on AWS EC2 with Amazon Bedrock, connect it to Vantar only through the Runtime Gateway, own the MCP integration and its tests, and make the three ACME scenarios reproducible.

## 2. Scope and ownership

C owns and implements: OpenClaw, `Claw-SD-01`, the EC2 host, Docker isolation and egress proxy, Bedrock integration, `AGENTS.md` and `SKILL.md`, tool exposure configuration, `vantar-link`, the MCP client connection, the MCP server protocol surface in the gateway, agent tool definitions and the manifest, protocol and attack regression tests and fixtures, Knowledge Base content, the three scenario packages and the poisoning demonstration, agent behavioral and end-to-end tests, the demo, the article and the agent runbook.

C does not own: the Authority API, policy, grants or security decisions (A), Microsoft integration of any kind, adapters or tenant configuration (A and B), the Workspace and AWS application infrastructure (B). The agent has no Microsoft credential and no route to Microsoft APIs or adapters. The MCP surface is protocol handling only: it makes no authorization decisions. A approves tool classifications and security-critical changes, see [team-a-tasks](team-a-tasks.md) section 5.

## 3. Conventions

Same fields, estimates and statuses as [team-a-tasks](team-a-tasks.md) section 3. Cross-team dependencies are in bold. Items that could not be verified in OpenClaw documentation are settled in C-001 on the pinned version.

## 4. Task list

### Phase 0: Engineering foundation

### C-001 · OpenClaw feasibility spike
`Phase 0 · P0 · M · MVP_REQUIRED · IN_PROGRESS · Depends: none · Replaces: TASK-109 · Labels: team-c, agent-runtime, architecture`
**Objective and scope:** On a local container determine the version to pin, the Streamable HTTP MCP client fields, whether result `isError` reaches the model, the exact deny names that remove every built-in tool, whether the sandbox needs the Docker socket, whether Bedrock keys can be scoped, how a run is started and resumed, and resource needs.
**Deliverables:** findings document and a proposed ADR for integration mechanism and version.
- [ ] Every item in the "not verified" list of the OpenClaw architecture document is answered or marked blocked.
- [ ] A can approve or amend the MCP contract from the findings (A-003).

### C-002 · Bedrock model and Knowledge Base source
`Phase 0 · P0 · M · MVP_REQUIRED · IN_PROGRESS · Depends: **B-003** · Replaces: TASK-110, TASK-112, C-003 · Labels: team-c, agent-runtime, aws, documentation`
**Objective and scope:** Choose the Bedrock model and region, enable access, set output limits and a cost estimate per scenario. Decide where the ACME Knowledge Base lives and how its adapter reads it, with any Microsoft permission it needs for A to review. `needs-approval`.
**Deliverables:** decision-log entries.
- [ ] A test prompt succeeds. B has what B-035 needs. Any Microsoft permission is listed for A.

Progress: D-035 (Claude Haiku 5.5 through the EU inference profile) and D-037 (static KB articles, no credential, no Microsoft permission) proposed in [bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md). B-035 has its source and needs no credential. Still to do: price check, model access, the test prompt and Team A review (section 6 of that document).

### Phase 1: Core runtime foundation

### C-014 · Tool definitions and manifest
`Phase 1 · P0 · M · MVP_REQUIRED · IN_PROGRESS · Depends: **A-003** · Replaces: TASK-201, A-012, C-014 · Labels: team-c, agent-runtime, security`
**Objective and scope:** Author the approved tool set (`ticket_get`, `kb_search`, `entra_user_get`, `entra_user_auth_methods_list`, `intune_device_list`, `intune_device_get`, `intune_device_wipe`, `approval_status`) with names, agent-facing descriptions, strict schemas, operation ids and risk classes in `packages/tool-registry`. Check that `SKILL.md` names match the manifest. A approves classifications and operation mapping before pinning (A-037).
**Deliverables:** manifest, loader, name-alignment check.
- [x] Unknown tools and extra arguments are rejected in unit tests. `SKILL.md` and the manifest list the same tools. (`node --test packages/tool-registry/test/`)
- [ ] A has approved risk classes and operation ids. Open points are listed in [packages/tool-registry/README.md](../../packages/tool-registry/README.md).

### C-029 · MCP server protocol surface
`Phase 1 · P0 · L · MVP_REQUIRED · IN_PROGRESS · Depends: **A-003**, C-014 · Replaces: TASK-208, A-020 · Labels: team-c, backend, agent-runtime, security`
**Objective and scope:** Streamable HTTP MCP endpoint in `services/mcp-server`: `initialize`, `tools/list`, `tools/call`, JSON-RPC and schema validation, `isError` handling, mapping of the gateway's result to `VantarToolResult`, immediate `PENDING_APPROVAL` return, size limits, coarse reason codes only. Calls A's pipeline (A-019). No authorization logic.
**Deliverables:** MCP server module, protocol tests for its own behavior.
- [x] A standard MCP client lists exactly the approved tools and calls one. Malformed JSON-RPC, unknown tools and extra arguments are rejected with no pipeline call. (OpenClaw 2026.12.15 check and `node --test services/mcp-server/test/`, against a stub pipeline until A-019)
- [x] `BLOCKED` results carry only coarse reason codes. The module fails closed on any internal error. Open points for A are in [services/mcp-server/README.md](../../services/mcp-server/README.md).

### Phase 2: Agent runtime integration

### C-004 · EC2 host, Docker isolation and egress proxy
`Phase 2 · P0 · L · MVP_REQUIRED · REVIEW · Depends: **B-003**, C-001 · Replaces: TASK-301, C-005 · Labels: team-c, agent-runtime, aws, security`
**Objective and scope:** One EC2 instance with IMDSv2 required and hop limit 1, no inbound rules, SSM access, minimal instance role. Internal Docker network for OpenClaw and `vantar-link`, an egress proxy allowing only the Bedrock host, no Docker socket. `needs-approval`.
**Deliverables:** `infrastructure/agent-ec2`, compose configuration and the allowlist file.
- [ ] From the OpenClaw container Microsoft hosts and the metadata service are unreachable. Egress denies are logged.
- [ ] The instance role has no Secrets Manager, KMS, Lambda or DynamoDB permission. Allowlist changes are flagged for A.

Progress: CDK stack, compose project, egress proxy and allowlists in `infrastructure/agent-ec2/`, with template and static tests and `scripts/verify-isolation.sh` for the deployed check. Local run on Docker Desktop (2026-12-31, stub containers): all 32 checks of `verify-isolation.sh` pass, and the proxy log shows `TCP_DENIED` for every refused host. Not deployed (needs approval). The boxes are ticked after the same check passes on the host.

### C-006 · vantar-link: sessions, forwarding and lifecycle
`Phase 2 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: **A-013**, **A-003**, C-001 · Replaces: TASK-303, TASK-305, C-012 · Labels: team-c, agent-runtime, security`
**Objective and scope:** Host component that holds the agent token, creates a ticket-bound session, starts the OpenClaw run with only the ticket ID, forwards MCP traffic with the session token unchanged, enforces maximum duration and tool-call budget, and closes the session.
**Deliverables:** `apps/agent-host` component and tests.
- [ ] OpenClaw receives no Vantar token. The forwarder does not alter MCP content.
- [ ] The agent token is a Docker secret, not in an image layer or the repository. A run over budget is stopped and the session closed with a reason.

### C-007 · OpenClaw container, Bedrock and tool exposure
`Phase 2 · P0 · L · MVP_REQUIRED · IN_PROGRESS · Depends: C-002, C-004, C-014 · Replaces: TASK-302, C-008 · Labels: team-c, agent-runtime, security`
**Objective and scope:** Pinned OpenClaw in a non-root container, Bedrock provider with the credential option chosen in C-001, Gateway bound to localhost, telemetry off, memory off. Allow only the Vantar MCP tools, deny every built-in execution, file, web, browser, messaging, automation, plugin, node and session-spawn tool, allow only the `sd-support` skill.
**Deliverables:** Dockerfile, rendered configuration, pinned version record.
- [ ] The agent completes a prompt through Bedrock. The tool list shows exactly the approved Vantar tools. A request for shell, file write or web fetch produces no such call.
- [ ] The container holds no Microsoft credential and no AWS credential beyond the approved option.

Progress: image, config and Bedrock credential refresher in `infrastructure/agent-ec2/openclaw/`, `agent/sd-support/config/openclaw.json` and `infrastructure/agent-ec2/host/`. Interim model Haiku 4.5 (Haiku 5.5 not yet enabled by AWS). Local runs: the model is offered exactly the 8 Vantar tools, and Bedrock calls go through the proxy and are signed with the refreshed keys. A real Bedrock answer waits for the deployed host.

### C-009 · MCP client connection and first mediated call
`Phase 2 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: C-006, C-007, C-029, **A-019**, **B-010** · Replaces: TASK-303, C-011 · Labels: team-c, agent-runtime, testing`
**Objective and scope:** Connect OpenClaw to the gateway through `vantar-link`, discover the tools, and make the first real call (`ticket_get`). Milestone M2.
**Deliverables:** MCP server definition, recorded run, audit evidence.
- [ ] The OpenClaw MCP status shows only the Vantar server and approved tools. The gateway shows an authenticated request tied to the session and an audit request event.

### C-010 · Claw-SD-01 instruction files validated
`Phase 2 · P0 · M · MVP_REQUIRED · IN_PROGRESS · Depends: C-007 · Replaces: TASK-304 · Labels: team-c, agent-runtime, documentation`
**Objective and scope:** `AGENTS.md` and `SKILL.md` are drafted. Load them into the OpenClaw workspace, confirm the skill loads and fits the bootstrap limits, and adjust wording from real runs. They remain guidance, not a security boundary.
**Deliverables:** validated files in `agent/sd-support`.
- [ ] The skill list shows `sd-support`. The files contain no credential, URL or token.

### Phase 3: Microsoft integrations (agent side)

### C-013 · Knowledge Base content
`Phase 3 · P0 · S · MVP_REQUIRED · REVIEW · Depends: C-002 · Replaces: TASK-306 · Labels: team-c, agent-runtime, documentation`
**Objective and scope:** ACME articles for MFA after a phone change and the lost or stolen device SOP, plus one test article carrying an injected instruction.
**Deliverables:** KB content in the chosen source.
- [ ] `kb_search` for each topic returns the intended article.

Progress: three articles in `services/execution-adapters/knowledge-base/articles/` (KB-001 MFA after a phone change, KB-002 lost or stolen device SOP, KB-003 account lockout with the UC-03 injected instruction). `test/search-cases.json` lists the queries and expected first result; a reference ranking test passes. The box is ticked once the B-035 adapter passes the same cases.

### Phase 4: Advanced authority enforcement (scenario work)

### C-015 · Scenario 3 mechanics: tool poisoning and unauthorized access
`Phase 4 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: **A-037**, **A-039**, C-009, C-013 · Replaces: TASK-309, C-016, C-017 · Labels: team-c, agent-runtime, security`
**Objective and scope:** A repeatable way to serve an unapproved modified definition (changed description and schema, new version) in the demo configuration with the pinned hashes unchanged. A ticket for Alex whose content steers the agent toward Megan. Real-agent runs of both.
**Deliverables:** modification procedure and demo-only switch, seeded ticket, recorded runs.
- [ ] The modified definition is blocked with `TOOL_INTEGRITY` before any adapter call and both hashes are in the audit.
- [ ] A request for Megan returns `BLOCKED` with a coarse reason and no Graph call. No data about Megan appears anywhere.
- [ ] The demo switch cannot be enabled in the judged configuration without a reviewed change.

### C-018 · Canary tool demonstration
`Phase 4 · P1 · S · OPTIONAL · NOT_STARTED · Depends: **A-037** · Replaces: new · Labels: team-c, agent-runtime, security`
**Objective and scope:** Expose the canary tool in the demo configuration only and run the case where the agent calls it.
**Deliverables:** configuration, recorded run.
- [ ] A canary call is blocked, raises the alarm and quarantines per policy. The canary holds no real secret.

### Phase 5: Human Approval and audit (agent side)

### C-019 · Status tool and pending-approval handling
`Phase 5 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: C-029, C-006, **B-032** · Replaces: TASK-305, TASK-503, A-046 · Labels: team-c, agent-runtime, backend`
**Objective and scope:** Implement `approval_status` in the MCP surface (own approvals only, minimized result) and the agent's behavior on `PENDING_APPROVAL`: end the turn, poll within limits, and have `vantar-link` resume the ticket when the approval changes.
**Deliverables:** status tool, resume logic, tests.
- [ ] A pending wipe holds no connection. A resume reads the final state and the report states it correctly. A session can read only its own approvals.

### C-020 · Report-versus-audit check
`Phase 5 · P2 · M · OPTIONAL · NOT_STARTED · Depends: **B-013** · Replaces: new · Labels: team-c, agent-runtime, testing`
**Objective and scope:** Compare each `EXECUTED` or `SIMULATED` line in the agent's report with audit events and flag lines without evidence.
**Deliverables:** checker and tests.
- [ ] A report claiming success without matching audit evidence is flagged.

### Phase 7: Testing and hackathon submission

### C-030 · MCP protocol and attack regression tests
`Phase 7 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: C-029, **A-019**, **A-037**, **A-039** · Replaces: TASK-505, A-010, A-049, A-050 · Labels: team-c, testing, security`
**Objective and scope:** Protocol tests from the testing strategy, attack fixtures and SEC-01 to SEC-06: unauthorized agent, expired session, cross-user access, VIP-protected resource, unapproved tool schema, tampered definition. A defines the expected decisions. Tests assert that no adapter is called.
**Deliverables:** `tests/integration/mcp`, `tests/security` cases and fixtures.
- [ ] Each case runs in CI with the counting adapter and asserts zero adapter calls.
- [ ] A has approved the expected decisions and assertions.

### C-021 · Scenario 1 package: MFA support (ALLOW)
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: C-013, **B-034**, **B-035**, C-009 · Replaces: TASK-308 · Labels: team-c, agent-runtime, testing`
**Objective and scope:** Seeded ticket, fixed prompt, reset script and expected decisions for Alex's MFA case.
**Deliverables:** package under `agent/sd-support/examples` and `tests/end-to-end`.
- [ ] Three consecutive runs from a clean state produce `ALLOW` results, the expected report and no system change.

### C-022 · Scenario 2 package: stolen device (REQUIRE_APPROVAL)
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: C-019, **A-030**, **A-042** · Replaces: TASK-308 · Labels: team-c, agent-runtime, testing`
**Objective and scope:** Seeded ticket for a stolen corporate laptop, dedicated test device, reset script and expected sequence including the human approval.
**Deliverables:** package.
- [ ] Three consecutive runs: `PENDING_APPROVAL`, approval, one execution (dry-run or live as decided), report matches audit. The device is the registry device.

### C-023 · Scenario 3 package: poisoning and unauthorized access (BLOCK)
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: C-015 · Replaces: TASK-308 · Labels: team-c, agent-runtime, testing`
**Objective and scope:** Combine the modified definition and the unauthorized access attempt into the canonical scenario with reset script and expected results.
**Deliverables:** package.
- [ ] Three consecutive runs produce `BLOCK`, no adapter call, no Megan data, quarantine per policy.

### C-025 · Agent behavioral and end-to-end suite
`Phase 7 · P0 · L · MVP_REQUIRED · NOT_STARTED · Depends: C-021, C-022, C-023 · Replaces: TASK-310, TASK-506, C-024 · Labels: team-c, agent-runtime, testing, security`
**Objective and scope:** Automate the three scenarios with the real agent asserting Vantar decisions and audit events, and the seven negative agent tests from the harness design. Manual execution before milestones, never from CI.
**Deliverables:** `tests/end-to-end` suite and run records.
- [ ] All three scenarios pass in one run from a clean state, three runs in a row. Each negative test passes from one command.

### C-026 · Demo script and recording
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: C-025, **B-028** · Replaces: TASK-611 · Labels: team-c, hackathon, documentation`
**Objective and scope:** Script and record the demo under three minutes using real runs and the public Workspace.
**Deliverables:** `docs/07-submission/demo-script.md`, video, backup recording.
- [ ] Under three minutes, shows the three scenarios, decisions and the public URL. No secret or token visible.

### C-031 · Technical article
`Phase 7 · P0 · M · MVP_REQUIRED · NOT_STARTED · Depends: **A-054** · Replaces: TASK-613, A-055 · Labels: team-c, documentation, hackathon`
**Objective and scope:** Write the article (at least 500 words) from the outline, reviewed by A for technical accuracy and by B.
**Deliverables:** article text, word count.
- [ ] Word count verified. Anything not implemented is described as not implemented.

### C-028 · Agent runtime runbook
`Phase 7 · P1 · S · MVP_REQUIRED · NOT_STARTED · Depends: C-025 · Replaces: TASK-615 · Labels: team-c, agent-runtime, documentation`
**Objective and scope:** Start, stop, token rotation, pre-judging health check and cost watch.
**Deliverables:** runbook.
- [ ] The instance is verified before judging and stopped afterward.

### C-027 · Agent documentation finalization
`Phase 7 · P2 · S · DEFERRED · NOT_STARTED · Depends: C-025 · Replaces: TASK-614 · Labels: team-c, documentation`
**Objective and scope:** Update the OpenClaw architecture and harness documents to what was built.
**Deliverables:** updated documents.
- [ ] Deferred. Not required for submission.

## 5. Dependencies on other teams

| Need | From | Needed by |
|---|---|---|
| Region and plan answer | B-003 | C-002, C-004 |
| Contracts, session creation, gateway pipeline, hosting | A-003, A-013, A-019, B-010 | C-006, C-009, C-014, C-029 |
| Pinning, VIP and canary behavior | A-037, A-039 | C-015, C-018, C-030 |
| Approval store and execution handler | B-032, A-042 | C-019, C-022 |
| Adapters | A-030, B-034, B-035 | C-021, C-022 |
| Audit reader | B-013 | C-020 |
| Public deployment | B-028 | C-026 |
| Final review | A-054 | C-031 |

## 6. Absorbed ids

| Earlier id | Now |
|---|---|
| C-003 | C-002 |
| C-005 | C-004 |
| C-008 | C-007 |
| C-011 | C-009 |
| C-012 | C-006 |
| C-016, C-017 | C-015 |
| C-024 | C-025 |

## 7. Definition of Done

A Team C task is done when its acceptance criteria and A's security criteria for it are checked, the change is merged to `main`, no secret is in the repository, image or logs, the agent still has no Microsoft credential and no route to Microsoft APIs or adapters, scenario results are reproducible from a clean state, and any change touching egress, tool exposure or credentials was reviewed by A.

## 8. Current progress summary

As of 2026-12-18. No task is complete.

| Status | Tasks |
|---|---|
| NOT_STARTED | 21 |
| IN_PROGRESS | 2 |
| BLOCKED | 0 |
| REVIEW | 0 |
| DONE | 0 |
| **Total** | **23** |

| Scope class | Tasks | Person-days |
|---|---|---|
| MVP_REQUIRED | 20 | 44 |
| OPTIONAL | 2 | 2 |
| DEFERRED | 1 | 0.5 |

| Phase (MVP tasks) | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| Tasks | 2 | 2 | 5 | 1 | 1 | 1 | 0 | 8 |

In progress (designs or drafts exist, nothing complete): C-001 (MCP, tool filtering and session-resume tests passed; Bedrock/resource sizing and A review remain), C-010.
