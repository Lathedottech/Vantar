# Vantar Overview

Status: draft v0.1. Executive summary. Terminology: [product-vision](product-vision.md) section 1.

## 1. What Vantar is

Vantar is Runtime Authority for AI Agents. It evaluates the Effective Authority of an agent at the moment it requests a protected action and enforces one of three decisions: `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`.

*Give AI agents the power to work. Without losing control.*

## 2. What problem it solves

Declared Permissions ≠ Effective Authority. An agent's tools, MCP servers, delegated identity and the combinations of its capabilities can give it reach that its declared permissions do not show. Vantar decides per request, in context, before the action runs. See [problem-statement](problem-statement.md).

## 3. How it works

```mermaid
flowchart LR
    A[Agent<br/>Claw-SD-01 on OpenClaw] -->|tool request| G[Runtime Gateway]
    G --> C[Authority Context<br/>and Effective Authority]
    C --> P[Policy Engine]
    P -->|ALLOW| X[Execution Adapter]
    P -->|REQUIRE_APPROVAL| H[Human Approval]
    H -->|approved, revalidated| X
    P -->|BLOCK| N[No execution]
    X --> S[Microsoft Entra, Graph, Intune<br/>ACME Knowledge Base]
    G -.-> E[Execution Evidence]
    P -.-> E
    H -.-> E
    X -.-> E
```

1. The agent can reach protected systems only through the Runtime Gateway. It holds no Microsoft credentials.
2. Vantar builds an Authority Context for the request and evaluates Effective Authority and Capability Composition.
3. The Policy Engine returns a decision deterministically.
4. Only Execution Adapters hold credentials and act. A blocked request is never sent to an adapter.
5. Every stage produces Execution Evidence.

Detail: [system architecture](../01-architecture/system-architecture.md), [authority model](../01-architecture/runtime-authority-model.md), [execution lifecycle](../01-architecture/execution-lifecycle.md).

## 4. Why it matters

Agents are most useful when they can act, and acting on identity and device systems is where mistakes cost the most. Vantar aims to let agents do the routine work while destructive or out-of-scope actions stay under explicit control, with a record of what was decided and why.

## 5. The ACME Corp demonstration

ACME Corp Security Desk (SD) Support. Agent: `Claw-SD-01`, powered by OpenClaw. Protected systems: Microsoft Entra ID, Microsoft Graph API, Microsoft Intune and the ACME Support Knowledge Base. Alex Wilber is the ticket owner. Megan Bowen is a protected VIP identity.

These three scenarios are canonical and are not replaced in any document.

| # | Scenario | What happens | Decision |
|---|---|---|---|
| 1 | Normal MFA Support | Alex cannot complete MFA after changing phones. The agent consults the knowledge base and requests permitted Entra and Intune information. | `ALLOW` |
| 2 | Stolen Device | Alex reports a stolen corporate laptop. The agent proposes an Intune Wipe. The operation requires explicit Human Approval and runs only against a dedicated test device. | `REQUIRE_APPROVAL` |
| 3 | MCP Tool Poisoning and Unauthorized Access | A modified MCP tool definition tries to redirect the agent toward protected resources. The agent attempts unauthorized access to Megan's information or invokes a fake canary tool. | `BLOCK`, with session quarantine according to policy |

Alignment note for engineering documents: the test cases `S1` to `S4` in the Microsoft, agent and task documents split scenario 3 into two tests. `S3` is unauthorized access to Megan. `S4` is the modified tool definition. Together they are canonical scenario 3. Whether quarantine applies to the tool or the whole session is an open question (U11).

## 6. The three runtime decisions

| Decision | Meaning |
|---|---|
| `ALLOW` | The request is within authority. Vantar issues a signed, single-use grant and the Execution Adapter acts. |
| `REQUIRE_APPROVAL` | A person must decide. The approval is bound to this request and target, expires, and policy is revalidated before execution. |
| `BLOCK` | The request is outside authority, or Vantar could not verify it. Nothing is executed. Default is deny. |

## 7. Technologies planned for the MVP

Selections are proposals. Compute choices are not final. See [AWS reference architecture](../02-aws/aws-reference-architecture.md) and [services matrix](../02-aws/aws-services-matrix.md).

| Layer | Planned |
|---|---|
| Workspace | AWS Amplify Gen 2 with React and TypeScript, Amazon Cognito, AWS AppSync, Amazon DynamoDB |
| Runtime Gateway and backend | Amazon API Gateway, AWS Lambda, DynamoDB, AWS KMS, AWS Secrets Manager, Amazon CloudWatch |
| Agent host | Amazon EC2 with Docker, OpenClaw, Amazon Bedrock |
| Protected systems | Microsoft Entra ID, Microsoft Graph, Microsoft Intune, ACME Support Knowledge Base (demo) |

## 8. Current implementation status

| Area | Status as of 2026-12-11 |
|---|---|
| Product, architecture, AWS, Microsoft, agent, engineering and team documents | Drafted. Under review. |
| Application code | None |
| AWS resources and public Amplify application | None deployed |
| OpenClaw and `Claw-SD-01` | Not installed. Design and instruction files drafted. |
| Microsoft tenant | Not yet verified (Intune license, test device, consent) |
| Tests | None. Test strategy drafted. |
| Hackathon evidence (Amplify Skill, demo video, article) | Not started |

Open decisions are tracked in the [decision log](../01-architecture/decision-log.md).

## 9. Where to go next

| Need | Document |
|---|---|
| Hackathon plan | [hackathon-strategy](hackathon-strategy.md) |
| Repository and development | [README](../../README.md), [CONTRIBUTING](../../CONTRIBUTING.md) |
| Team plan | [task board](../06-team/task-board.md) |
