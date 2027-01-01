# Vantar: Why Declared Permissions Are Not Effective Authority

Article 1 of 3 for AWS Builder Center (submission requirement R6). Before publishing: fill in the cost section and remove "planned" for anything finished by then.

---

When we connect an AI agent to enterprise systems, we usually start by listing its permissions: which tools it can call, which APIs it can access, and which identity it acts under.

That list is useful. It is also incomplete.

An agent does not act through one permission at a time. It acts through a combination of tools, MCP servers, APIs, delegated identity, target resources, task context and earlier actions in the session. Once those pieces are connected, the agent may be able to cause much more than any single declaration suggests.

That is the idea behind Vantar: **Declared Permissions ≠ Effective Authority.**

## Where the gap appears

A tool description says what a tool is for. But the model reads that description as text. It can be wrong, changed or hostile, and it does not limit what the tool can actually do.

Instruction files such as `AGENTS.md` and `SKILL.md` describe how the agent should behave. They are guidance, not enforcement.

A Microsoft Graph application permission describes an API surface. It does not say which user or device a specific call will affect. Delegated identity adds another layer: the real authority is the intersection of the agent, the identity and the target.

The hardest case is composition. Two tools can look safe when approved separately and still create a dangerous path when combined. We call this **Capability Composition**.

## An authority layer, not another runtime

Vantar is an authority layer for autonomous AI agents. It does not replace the agent runtime. The agent keeps running where it runs. Vantar evaluates each protected action in context and enforces the organization's boundaries before execution.

For each request, Vantar builds an **Authority Context** from trusted server data, never from the agent: agent, session, ticket, delegated identity, tenant, tool, operation, target and policy version. It computes the **Effective Authority** the request would exercise, checks the tool's integrity against an approved hash, and returns one deterministic decision: **ALLOW**, **REQUIRE_APPROVAL** or **BLOCK**.

Our longer-term design adds an Authority Graph across agents, identities and resources, to estimate blast radius and detect authority drift. That part is design, not code yet.

## Why enforcement has to happen before execution

Monitoring tells us what happened. For destructive actions that is not enough: a good audit log cannot undo a device wipe. Authority is exercised when a protected action executes, so that is where control belongs.

In the MVP, the control point is a Runtime Gateway in front of Execution Adapters. Only the adapters hold Microsoft credentials, and the agent never does. A blocked request never reaches an adapter. Our security test suite checks this with thousands of random requests and injected faults. An approval is bound to one request and one target, can be used only once, and is re-evaluated before execution. Every stage writes evidence before anything runs: request, evaluation, decision, approval, execution and outcome.

## How it runs on AWS

The Workspace is an AWS Amplify Gen 2 app. It uses Amazon Cognito with administrator-created accounts, TOTP MFA and no guest access. The agent runs on Amazon EC2 in an isolated container, with Amazon Bedrock for the model. The Runtime Gateway runs on AWS Lambda behind an HTTP API. Grants are signed with an AWS KMS HMAC key, and the evidence trail goes to Amazon DynamoDB.

## Our "aha" moment

We expected the policy engine to be the hard part. It wasn't. The surprise was that **an approval is not permission.** Between the approver's click and the action, the device owner, the ticket or the policy can change. So Vantar treats an approval as a request to re-check: it rebuilds the context, evaluates again, and lets each approval run once.

## A tip for builders

Install the AWS Agent Toolkit with the Amplify skill, and tell your coding assistant to read it before it touches `amplify/`. Also deploy early. Two of our failures appeared only at deploy time, never in tests:

- reserved Lambda concurrency on a new account (our quota was 10),
- a permission that created a circular dependency between nested CloudFormation stacks.

## What we learned, and what we would do differently

The contracts between the three parts of the team (authority core, AWS backend, agent side) were the real backbone. We would agree on them in the first week. Every later change meant regenerating fixtures and hash vectors and collecting sign-offs again. We would also run an independent security review on every authority PR from day one. Those reviews found real problems our own tests missed: a replay path, a missing policy file that silently weakened protection, and a Graph path not bound to its grant.

## What it costs to run

*[Fill in from AWS Billing before publishing: cost so far, main cost drivers, and which services stayed in the free tier. The Amplify free-tier question is still open with AWS Support.]*

## MVP scope

For the Amplify Your Ideas hackathon, we kept the scope narrow:

- one OpenClaw agent,
- Microsoft Entra ID, Microsoft Graph and Microsoft Intune,
- a demo knowledge base,
- four policies,
- a Workspace with sign-in (the approval queue is planned),
- three ACME Corp scenarios.

The device wipe runs in dry-run mode only.

We do not claim production hardening, multi-tenant operation, compliance certification or coverage beyond these scenarios. Vantar governs only actions that pass through it. Any other route or credential an agent has to a protected system must be closed by network and credential isolation.

Vantar does not make a model behave. It limits what the model's output can do.

## Closing

Agents become useful when organizations give them access to real systems. The engineering problem is to make that access visible, contextual and enforceable. Declared permissions are the starting point. Effective Authority is what we need to compute.

*Give AI agents the power to work. Without losing control.*

*Next: "Building the Runtime Authority Layer" (architecture) and "From MCP Tool Poisoning to Agent Containment" (security).*
