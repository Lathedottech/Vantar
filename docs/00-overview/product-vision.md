# Product Vision

Status: draft v0.1. Nothing described here as a capability is implemented yet. Implementation status is tracked in [overview](overview.md) section 7.

## 1. Product identity

| Item | Value |
|---|---|
| Name | Vantar |
| Category | Runtime Authority for AI Agents |
| Positioning | Vantar: Runtime Authority for AI Agents |
| Thesis | Declared Permissions ≠ Effective Authority |
| Tagline | Give AI agents the power to work. Without losing control. |

### Terminology

These terms are used the same way in every Vantar document.

| Term | Meaning | Name used in earlier engineering documents |
|---|---|---|
| Runtime Authority | The control a system holds over what an agent may actually do at the moment it acts | Runtime Authority layer |
| Effective Authority | What an agent can really cause through its tools, delegated identity, target resource, task and prior actions in the session | Effective authority |
| Capability Composition | Authority that appears only when capabilities are combined across calls | Capability composition analysis |
| Authority Context | The record Vantar builds for each request: agent, session, task, delegated identity, tool, operation, target, capabilities, policy version | `AuthorityContext` |
| Runtime Gateway | The single entry point through which the agent reaches protected actions, including the MCP interface | MCP Gateway, gateway |
| Policy Engine | The deterministic component that turns an Authority Context into `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK` | Policy engine |
| Execution Adapter | The only component that holds credentials for a protected system and performs the action | Execution adapter |
| Human Approval | An explicit person's decision, bound to one request and target, for actions policy does not allow automatically | Approval |
| Execution Evidence | The recorded, ordered trail of request, evaluation, decision, approval, execution and outcome | Audit events |

## 2. Vision

Organizations let AI agents do real work in enterprise systems because what each agent can actually do is visible, evaluated in context and enforced before a protected action runs.

## 3. Mission

Give agents the access they need to be useful, and keep every protected action inside boundaries the organization sets. Evaluate Effective Authority at execution time, enforce `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`, and leave Execution Evidence for every decision.

## 4. Core problem

Agents act through tools, MCP servers, APIs and delegated identities. The permissions someone declared for an agent do not necessarily describe what it can do once those pieces are connected. Details, evidence and open hypotheses are in [problem-statement](problem-statement.md).

## 5. Product thesis

**Declared Permissions ≠ Effective Authority.**

| Declared permission | What it says | Why it is not the same as Effective Authority |
|---|---|---|
| Tool manifest or MCP description | What a tool is for | A description is text the model reads. It can be wrong, changed or hostile, and does not limit what the tool can do. |
| Agent instruction files (AGENTS.md, SKILL.md) | How the agent should behave | Guidance only. OpenClaw's own documentation states that the Tools section of `AGENTS.md` does not control tool availability. |
| Application permission in Microsoft Graph | What an app registration may call | An administrator grants it for an API surface. Which user or device a given call touches is not part of the declaration. |
| Delegated identity | Whose behalf the agent acts on | Authority is the intersection of agent, identity and target. A broad identity grants broad reach. |
| Individual tool approvals | Each tool looked acceptable alone | Combining tools can create an access path no single approval covered (Capability Composition). |

Vantar evaluates the authority behind each request, using its Authority Context, and decides before the action runs.

### Why authority over protected actions, not monitoring

- Monitoring records what happened. For a destructive or irreversible action, such as a device wipe, a record after the fact does not undo it.
- Authority is exercised at one point: when a protected action executes. Control placed at that point holds whatever the model was told, persuaded to do or confused about.
- When the credentials for the protected system sit only behind Execution Adapters, an agent that bypasses its instructions still has no capability to act directly.
- Vantar still produces Execution Evidence. The evidence supports review and accountability. It is not the control.

## 6. Target users and organizations

These are the intended users for the first product direction. They are hypotheses, not validated market research.

| Group | Need |
|---|---|
| IT operations and security teams at organizations that run or pilot AI agents against identity and device systems (for example Microsoft Entra ID and Intune) | Let agents handle support work without giving them unreviewed authority over people and devices |
| Platform and AI engineering teams that connect agents to enterprise tools through MCP | A control point that does not depend on the agent following instructions |
| Approvers (for example Security Desk leads) | A clear, specific request to approve, with the target and operation visible |
| Auditors and risk owners | Ordered Execution Evidence for each protected action |

## 7. Core capabilities

All capabilities below are designed. None is implemented yet (see [overview](overview.md) section 7). Design documents are linked.

| Capability | Purpose | Design |
|---|---|---|
| Agent identity and sessions | Know which agent acts, for which task and delegated identity | [system architecture](../01-architecture/system-architecture.md) |
| Runtime Gateway | Single route from the agent to protected actions | [MCP integration](../04-agent/mcp-integration.md) |
| Tool registry and definition integrity | Treat tool definitions as untrusted until approved, detect changes | [ADR-0005](../01-architecture/architecture-decisions/0005-tool-definition-integrity.md) |
| Effective Authority evaluation | Compute what the request would actually cause | [authority model](../01-architecture/runtime-authority-model.md) |
| Capability Composition analysis | Detect authority created by combining calls | [authority model](../01-architecture/runtime-authority-model.md) |
| Policy Engine | Deterministic decision with a reason | [ADR-0004](../01-architecture/architecture-decisions/0004-deterministic-policy-llm-non-authoritative.md) |
| Human Approval | Bound, single-use, revalidated approval | [ADR-0006](../01-architecture/architecture-decisions/0006-approval-binding-and-revalidation.md) |
| Execution Adapters | Credential isolation and controlled execution | [ADR-0003](../01-architecture/architecture-decisions/0003-graph-credentials-only-in-vantar-backend.md) |
| Execution Evidence | Ordered, separate records of each stage | [API contracts](../05-engineering/api-contracts.md) section 7 |

## 8. Product boundaries

Vantar is not:
- A chatbot or an AI assistant.
- An AI coding agent.
- A generic observability dashboard.
- A SIEM replacement.
- An identity provider replacement. It relies on the identity systems it protects.
- A generic prompt-injection detector. It does not try to decide whether text is malicious. It limits what an injected instruction can cause.
- A replacement for OpenClaw or any agent runtime. The agent runs independently.

Limits of the approach:
- Vantar governs only actions that pass through it. If an agent has another route or credential to a protected system, Vantar does not cover it. Network isolation and credential isolation are part of the design for that reason.
- Vantar does not make the model behave. It bounds what the model's output can do.
- Policy quality bounds protection. A permissive policy yields permissive decisions.

## 9. Differentiation

These are design properties of Vantar. They are not comparisons with other products.

1. **Context-aware decisions.** A decision uses the delegated identity, target resource, task and session history, not only the tool name.
2. **Enforcement by structure.** Protected-system credentials exist only behind Execution Adapters, and a blocked request is never passed to an adapter.
3. **Bound Human Approval.** Approval applies to one request and target, is single use, and is revalidated before execution.
4. **Tool definition integrity.** Definitions are untrusted until approved and pinned, and a changed definition is detected.
5. **Separated Execution Evidence.** Request, evaluation, decision, approval, execution and outcome are recorded as distinct events.

## 10. Long-term direction

These are directions under consideration. None is committed or scheduled.

- More agents and agent runtimes under one authority model.
- More protected systems and Execution Adapters.
- Policy authoring and review workflows for security teams.
- Richer analysis of Capability Composition across tools and sessions.
- Authority reviews: showing, per agent, what it could do and what it has done.
- Alignment with the organization's existing identity and governance processes.

## 11. MVP scope versus future roadmap

| Area | MVP (hackathon) | Future (not committed) |
|---|---|---|
| Agent | One OpenClaw agent, `Claw-SD-01` | Multiple agents and runtimes |
| Protected systems | Microsoft Entra ID, Microsoft Graph, Microsoft Intune, ACME Support Knowledge Base (demo tenant) | Other enterprise systems |
| Decisions | `ALLOW`, `REQUIRE_APPROVAL`, `BLOCK` | Richer outcomes, such as scoped or time-limited grants |
| Policies | Four policies: ticket ownership, destructive actions, VIP protection, tool integrity | Policy authoring interface, shared policy libraries |
| Composition | At least one demonstrable rule | Broader analysis |
| Approval | Workspace approval queue, real-time updates | Delegation, escalation chains, external approval channels |
| Evidence | Six-category audit timeline | Retention controls, export, reporting |
| Workspace | Public Amplify app: agents, decisions, approvals, audit | Multi-tenant administration |
| Scenarios | Three canonical ACME Corp scenarios | Additional use cases |

Not in the MVP: production hardening, multi-tenant operation, compliance certifications, automated detection of malicious content, and any claim of coverage beyond the demonstrated scenarios.

See [overview](overview.md) for the three scenarios and the current status.
