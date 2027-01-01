<div align="center">

<img src="docs/brand/Metallic%20V%20in%20Hexagonal%20Ring.png" alt="Vantar logo" width="150" />

<h1>VANTAR</h1>

<h3>Runtime Authority for AI Agents</h3>

<p><strong>Authority, before execution.</strong></p>

<p>Vantar is a runtime authority layer that governs AI agents in enterprise environments.<br />
It evaluates identity, context, permissions and tool integrity before protected operations execute.</p>

<p>
  <img alt="Hackathon: AWS Amplify Your Ideas" src="https://img.shields.io/badge/Hackathon-AWS%20Amplify%20Your%20Ideas-b86e00?labelColor=1f2328" />
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/License-Apache--2.0-2f6feb?labelColor=1f2328" /></a>
  <img alt="Platform: AWS Amplify (planned)" src="https://img.shields.io/badge/Platform-AWS%20Amplify%20(planned)-5b4bd5?labelColor=1f2328" />
  <img alt="Language: TypeScript (planned)" src="https://img.shields.io/badge/Language-TypeScript%20(planned)-3178c6?labelColor=1f2328" />
  <img alt="Status: design phase" src="https://img.shields.io/badge/Status-design%20phase-6e7781?labelColor=1f2328" />
  <img alt="Built with Grok Build" src="https://img.shields.io/badge/Built%20with-Grok%20Build-1a1a1a?labelColor=1f2328" />
</p>

<p>
  <a href="docs/00-overview/overview.md">Overview</a> ·
  <a href="docs/01-architecture/system-architecture.md">Architecture</a> ·
  <a href="docs/00-overview/use-cases.md">Use Cases</a> ·
  <a href="docs/06-team/task-board.md">Task Board</a> ·
  <a href="docs/07-submission/hackathon-timeline.md">Hackathon Timeline</a> ·
  <a href="docs/research/real-world-threat-evidence.md">Threat Evidence</a>
</p>

</div>

---

> **Declared Permissions ≠ Effective Authority.**

Vantar evaluates what an AI agent can actually do at the moment it requests a protected action, and enforces one of three decisions: `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`. It governs what AI agents can actually do across enterprise tools through verifiable, real-time runtime authority enforcement.

*Give AI agents the power to work. Without losing control.*

**Status: in development.** The authority core is built and tested (sessions, Authority Context, policy engine, grants, tool integrity, gateway pipeline, dry-run wipe handler). The Amplify Workspace and landing page are deployed. Real Microsoft calls, the approval backend and the Workspace screens are still in progress. See [Current implementation status](#current-implementation-status).

| | |
|---|---|
| Public application | https://main.dcgo7jg7xy7mh.amplifyapp.com (landing page and Workspace sign-in; agent flows not wired yet) |
| Demo video | _Placeholder: URL to be added_ |
| Article | _Placeholder: URL to be added_ |
| Architecture image | [AWS reference architecture](docs/brand/vantar-aws-reference-architecture.jpg) |

## The problem

AI agents act through tools, APIs, MCP servers, delegated identities and connected services. Their declared permissions (a role, an API scope, a tool list, instructions) do not necessarily describe what they can cause once those pieces are connected. Logging an unauthorized action after it ran does not undo it.

Vantar addresses that gap by evaluating authority **before** a protected operation executes. Details: [problem statement](docs/00-overview/problem-statement.md).

## How Vantar works

```text
Agent → Vantar Gateway → Authority Evaluation → Policy Decision → Controlled Execution → Audit & Evidence
```

```mermaid
flowchart LR
    A[Agent<br/>Claw-SD-01 on OpenClaw] -->|tool request| G[Runtime Gateway]
    G --> C[Authority Context<br/>Effective Authority]
    C --> P[Policy Engine]
    P -->|ALLOW| X[Execution Adapter]
    P -->|REQUIRE_APPROVAL| H[Human Approval]
    H -->|approved, revalidated| X
    P -->|BLOCK| N[No execution]
    X --> S[Microsoft Entra, Graph, Intune<br/>ACME Knowledge Base]
```

| Decision | Meaning |
|---|---|
| `ALLOW` | The requested operation satisfies the applicable authority policy. |
| `REQUIRE_APPROVAL` | The operation requires an authorized human approval. |
| `BLOCK` | The operation is not authorized and must not execute. |

- The agent reaches protected systems only through the Runtime Gateway. It holds no Microsoft credentials.
- Vantar builds an Authority Context, evaluates Effective Authority and Capability Composition, and applies deterministic policy.
- Only Execution Adapters hold credentials. A blocked request is never passed to an adapter.
- Every stage produces Execution Evidence.

Vantar is not a chatbot, an AI coding agent, a generic observability dashboard, a SIEM or identity provider replacement, or a prompt-injection detector. Vision, terminology and boundaries: [product vision](docs/00-overview/product-vision.md). Executive summary: [overview](docs/00-overview/overview.md).

## Key capabilities

All capabilities below are **designed and documented. None is implemented yet.**

| Capability | What it is for | Status |
|---|---|---|
| Runtime Authority Evaluation | Compute the Effective Authority of each request, including Capability Composition | Designed |
| Identity and context validation | Agent identity, ticket-bound sessions, delegated identity, ticket ownership and resource scope | Designed |
| Deterministic policy enforcement | `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK` from versioned policies, default deny | Designed (policy files are placeholders) |
| MCP tool integrity | Tool definitions untrusted until approved, SHA-256 pinning, quarantine | Designed |
| Human Approval | Bound to one request and target, single use, revalidated before execution | Designed |
| Controlled execution | Credentials only behind Execution Adapters, signed single-use grants | Designed |
| Audit and evidence | Six separate event categories with a per-request hash chain | Designed |

Design references: [authority model](docs/01-architecture/runtime-authority-model.md), [trust boundaries](docs/01-architecture/trust-boundaries.md), [execution lifecycle](docs/01-architecture/execution-lifecycle.md), [architecture decisions](docs/01-architecture/architecture-decisions/).

## Architecture

![Vantar Runtime Authority: AWS reference architecture](docs/brand/vantar-aws-reference-architecture.jpg)

The runtime flow is shown above. Components, control plane and execution plane: [system architecture](docs/01-architecture/system-architecture.md). AWS design: [AWS reference architecture](docs/02-aws/aws-reference-architecture.md), [services matrix](docs/02-aws/aws-services-matrix.md), [deployment architecture](docs/02-aws/deployment-architecture.md), [IAM security model](docs/02-aws/iam-security-model.md). Microsoft design: [ACME environment architecture](docs/03-microsoft/acme-environment-architecture.md), [permissions matrix](docs/03-microsoft/permissions-matrix.md). Agent design: [OpenClaw architecture](docs/04-agent/openclaw-architecture.md), [MCP integration](docs/04-agent/mcp-integration.md).

## Use cases

ACME Corp Security Desk (SD) Support. Agent `Claw-SD-01` runs on OpenClaw and investigates support tickets. It requests actions through Vantar against Microsoft Entra ID, Microsoft Graph, Microsoft Intune and the ACME Support Knowledge Base. Alex Wilber is the ticket owner. Megan Bowen is a protected VIP identity.

| Use case | Scenario | Decision |
|---|---|---|
| **UC-01 Normal MFA Support** | Alex cannot complete MFA after changing phones. The agent consults the knowledge base and requests permitted Entra and Intune information. | `ALLOW` |
| **UC-02 Stolen Device** | Alex reports a stolen corporate laptop. The agent proposes an Intune Wipe. It needs explicit Human Approval and runs only against a dedicated test device. | `REQUIRE_APPROVAL` |
| **UC-03 MCP Tool Poisoning and Unauthorized Access** | A modified MCP tool definition tries to redirect the agent toward protected resources. The agent attempts unauthorized access to Megan's information or invokes a fake canary tool. | `BLOCK`, with session quarantine according to policy |

Workflows, expected evidence, acceptance criteria and task links for each: [use cases](docs/00-overview/use-cases.md). None is implemented yet.

## Technology stack

Nothing below is implemented yet. It is the documented architecture. Selections are proposals until recorded as ADRs. TypeScript as the language baseline is recorded in [ADR-0007](docs/01-architecture/architecture-decisions/0007-technology-baseline.md).

| Layer | Technology | Status |
|---|---|---|
| Workspace | AWS Amplify Gen 2, React, TypeScript, Amazon Cognito, AWS AppSync, Amazon DynamoDB | Planned |
| Backend | Amazon API Gateway, AWS Lambda, AWS KMS, AWS Secrets Manager, Amazon CloudWatch | Planned |
| Agent | OpenClaw on Amazon EC2 with Docker, Amazon Bedrock | Planned |
| Protected systems | Microsoft Entra ID, Microsoft Graph API, Microsoft Intune, ACME Support Knowledge Base (demo) | Planned integration |

Costs: [cost estimates](docs/02-aws/cost-estimates.md).

## Quick Start

**There is nothing to install or run yet.** The repository contains documentation, design and plans. It has no `package.json`, no build scripts and no `.env.example`, so no setup commands are given here. Commands will be added when the first component exists.

| Step | Today | Planned |
|---|---|---|
| 1. Clone the repository | `git clone <repository-url>` (replace with this repository's URL) | |
| 2. Read the documentation | Start with the [overview](docs/00-overview/overview.md) and the [documentation index](#documentation) | |
| 3. Configure the environment | No variables are required yet | Proposed `VANTAR_*` variables are in [coding standards](docs/05-engineering/coding-standards.md) section 7. `.env.example` comes with task B-001. |
| 4. Deploy to AWS Amplify | Not available | Task B-004, see the [task board](docs/06-team/task-board.md) |
| 5. Run the demo | Not available | Scenarios run through the real agent from task C-021 onward |

## Documentation

| Topic | Documents |
|---|---|
| Product | [Overview](docs/00-overview/overview.md), [Product vision](docs/00-overview/product-vision.md), [Problem statement](docs/00-overview/problem-statement.md), [Use cases](docs/00-overview/use-cases.md) |
| Architecture | [System architecture](docs/01-architecture/system-architecture.md), [Runtime authority model](docs/01-architecture/runtime-authority-model.md), [Trust boundaries](docs/01-architecture/trust-boundaries.md), [Execution lifecycle](docs/01-architecture/execution-lifecycle.md), [ADRs](docs/01-architecture/architecture-decisions/) |
| AWS | [Reference architecture](docs/02-aws/aws-reference-architecture.md), [Services matrix](docs/02-aws/aws-services-matrix.md), [Deployment](docs/02-aws/deployment-architecture.md), [IAM model](docs/02-aws/iam-security-model.md), [Costs](docs/02-aws/cost-estimates.md) |
| Microsoft | [ACME environment](docs/03-microsoft/acme-environment-architecture.md), [Entra and Graph](docs/03-microsoft/entra-graph-integration.md), [Intune](docs/03-microsoft/intune-integration.md), [Permissions matrix](docs/03-microsoft/permissions-matrix.md), [Data flow](docs/03-microsoft/data-flow.md) |
| Agent | [OpenClaw architecture](docs/04-agent/openclaw-architecture.md), [Agent harness design](docs/04-agent/agent-harness-design.md), [MCP integration](docs/04-agent/mcp-integration.md) |
| Engineering | [Coding standards](docs/05-engineering/coding-standards.md), [Testing strategy](docs/05-engineering/testing-strategy.md), [API contracts](docs/05-engineering/api-contracts.md) |
| Team | [Responsibilities](docs/06-team/responsibilities.md), [Task board](docs/06-team/task-board.md), [Scope summary](docs/06-team/scope-summary.md), [Integration plan](docs/06-team/integration-plan.md) |
| Hackathon | [Strategy](docs/00-overview/hackathon-strategy.md), [Timeline](docs/07-submission/hackathon-timeline.md) |
| Security | [SECURITY.md](SECURITY.md), [Trust boundaries](docs/01-architecture/trust-boundaries.md), [Real-world threat evidence](docs/research/real-world-threat-evidence.md) |

## Repository structure

```text
AGENTS.md, CONTRIBUTING.md, SECURITY.md, README.md
.kiro/              steering and specs
docs/               00-overview, 01-architecture, 02-aws, 03-microsoft,
                    04-agent, 05-engineering, 06-team, 07-submission, research, brand
apps/               workspace, agent-host
services/           runtime-gateway, authority-engine, policy-engine, mcp-server,
                    approval-service, execution-adapters (entra-graph, intune, knowledge-base)
packages/           contracts, agent-identity, tool-registry, audit-events
infrastructure/     amplify, aws, agent-ec2, monitoring
agent/sd-support/   AGENTS.md, SKILL.md for Claw-SD-01
policies/           ticket-ownership, destructive-actions, vip-protection, tool-integrity
tests/              unit, integration, security, end-to-end
```

Folders under `apps/`, `services/`, `packages/`, `infrastructure/` and `tests/` are empty placeholders today. Layout rules: [repository structure](docs/05-engineering/repository-structure.md).

## Current implementation status

As of 2026-12-11.

| Area | Status |
|---|---|
| Product, architecture, AWS, Microsoft, agent, engineering, team documentation | Drafted |
| Agent instruction files (`agent/sd-support`) | Drafted. Not deployed. |
| Policy files | Placeholders |
| Runtime Gateway, Policy Engine, Execution Adapters, Human Approval | Not implemented |
| Amplify Workspace and public deployment | Not implemented |
| OpenClaw agent running | Not installed |
| Microsoft tenant integration | Not started |
| Tests and CI | Not started. Test strategy drafted. |

## Roadmap

| Stage | Content | Status |
|---|---|---|
| 1 | Repository and contracts | Planned |
| 2 | Runtime Gateway and Policy Engine | Planned |
| 3 | OpenClaw and MCP integration | Planned |
| 4 | Microsoft Execution Adapters | Planned |
| 5 | Human Approval and Execution Evidence | Planned |
| 6 | Amplify Workspace and submission | Planned |

Task-level plan: [task board](docs/06-team/task-board.md). Milestones: [integration plan](docs/06-team/integration-plan.md). Longer-term direction is described, without commitments, in [product vision](docs/00-overview/product-vision.md) section 10.

## Security and limitations

Security principles of the design:

1. Default deny. Errors, timeouts and missing data produce `BLOCK`.
2. Deterministic policy decides. Model output never authorizes an action, and instruction files are guidance, not a security boundary.
3. Enforcement happens before protected execution. A blocked request never reaches an Execution Adapter.
4. The agent is untrusted. It holds no Microsoft credentials and has no route to Microsoft APIs or Execution Adapters.
5. Human Approval is bound to one request and target, single use, expiring, and revalidated before execution.
6. Tool definitions are untrusted until approved, and a changed definition is detected.
7. Identity, ticket ownership and scope are validated server-side for every request.
8. Every decision and execution leaves Execution Evidence. The store is append-only by IAM design and tamper-evident. It is not claimed to be immutable.

Limitations:

- These are design properties. The prototype does not implement or verify them yet.
- Vantar does not provide complete protection against all AI agent attacks. It governs only actions that pass through it. An agent with another route or credential to a protected system is outside its control.
- It does not stop malicious behavior by authorized users, compromise of the underlying infrastructure or identity providers, or vulnerabilities in third-party services.
- Policy quality bounds protection: a permissive policy gives permissive decisions.

Reporting and rules: [SECURITY.md](SECURITY.md). Threat context from published AI-agent incidents and threat intelligence, with what the prototype does and does not show: [real-world threat evidence](docs/research/real-world-threat-evidence.md).

## AWS Amplify Your Ideas hackathon

Vantar is being prepared as a submission to the AWS Amplify Your Ideas hackathon. The planned workspace runs on AWS Amplify Gen 2. Submission deadline: January 15, 2027, 11:59 PM PST. Official dates, internal target dates and the schedule are in the [hackathon timeline](docs/07-submission/hackathon-timeline.md). Submission requirements, judging strategy and open items to verify are in the [hackathon strategy](docs/00-overview/hackathon-strategy.md). Category tag: to be selected (current recommendation: `#workplace-efficiency`). The project has no results, awards or finalist status.

## Contributing and development

See [CONTRIBUTING.md](CONTRIBUTING.md), [coding standards](docs/05-engineering/coding-standards.md), [testing strategy](docs/05-engineering/testing-strategy.md) and [API contracts](docs/05-engineering/api-contracts.md). Build and run instructions will be added when the first component exists.

## Contributors

Human team: [Oussama Rahmani](https://github.com/ousssamarahmani), [Mohamed Amine Boughnimi](https://github.com/HammaBG), [marouan-ben](https://github.com/marouan-ben).

Coding agents used on this repository: [Kiro](https://kiro.dev) / [Claude](https://github.com/claude) for the earlier implementation; [Grok Build](https://github.com/cursoragent) (`cursoragent`) for later implementation, tests and review. Humans remain accountable for every merge. GitHub lists those agents in the repo Contributors sidebar from `Co-authored-by` trailers on merged commits. See [CONTRIBUTING](CONTRIBUTING.md).

## License

Vantar is licensed under the [Apache License 2.0](LICENSE).
