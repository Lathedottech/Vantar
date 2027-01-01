# Building the Runtime Authority Layer

Article 2 of 3 for AWS Builder Center. Architecture. Before publishing: update the status table to what is merged and deployed on that day.

---

In the first article we argued that an agent's declared permissions are not its effective authority. This article is about the engineering: where Vantar sits, what happens to a single tool call, and which design rules keep the decision trustworthy.

![Vantar Runtime Authority: AWS reference architecture](../../brand/vantar-aws-reference-architecture.jpg)

## One rule shapes everything

Nothing the agent says is trusted as authority. The agent, Claw-SD-01, runs OpenClaw in its own container and holds no Microsoft credentials. It can ask for a tool call. It cannot say who it acts for, which tenant it belongs to, which capabilities it has, or which policy version applies. If a tool call carries a field like `tenantId` or `capabilities`, the request is refused as malformed.

Everything Vantar decides on comes from server-held data: the agent registration, the ticket the session is bound to, verified registries of users and devices, the approved tool manifest and the policy files.

## The path of one tool call

**1. Agent request.** OpenClaw calls a tool over MCP. A small host process, vantar-link, holds the agent's session token and forwards the call to the Vantar MCP server. OpenClaw never sees a Vantar token. The link only accepts calls that present its own shared token, listens on loopback by default, and counts every tool call against a per-run budget.

**2. Session and tool integrity.** The Runtime Gateway checks that the session is valid and bound to one ticket. It computes the hash of the tool definition it is about to use, with canonical JSON and SHA-256, and compares it with a pinned list generated from the approved manifest. A mismatch quarantines the agent and tool.

**3. Authority Context.** The gateway builds the context: agent, session, ticket, delegated identity (the ticket's requester), requester tenant, agent tenant, target tenant, tool, operation, target resource and policy version. Identity and device references are matched exactly, with no case folding, trimming or decoding, so `ALEX@...` is not Alex.

**4. Effective Authority and policy.** An evaluator lists the operation and resource pairs the request would actually exercise, and why: ticket owner, owned device, out of scope, protected identity. A composition check flags dangerous combinations of capabilities. The Policy Engine then evaluates four declarative YAML policies: ticket ownership, VIP protection, destructive actions and tool integrity. Precedence is fixed: any BLOCK wins, then REQUIRE_APPROVAL, then ALLOW. No matching allow rule means BLOCK.

**5. Controlled execution.** Audit events are written first. If that write fails, the request is blocked. Only for ALLOW does the gateway issue a grant: an HMAC-signed, single-use token bound to the request id, operation, target, parameter digest and key id, with a short lifetime. The adapter verifies the grant before anything else, then runs its own checks. For REQUIRE_APPROVAL the gateway creates a pending approval and executes nothing. When a human approves, Vantar rebuilds the context from current data, re-runs the policy, and lets the approval run once.

**6. Audit and evidence.** Every stage appends an event to a hash chain per request: tool request, authority evaluation, policy decision, approval, execution started, outcome. Each event's hash covers the previous one, so a changed or removed event is detectable.

## Design choices we would repeat

- **Fail closed at every stage.** Unknown tool, malformed input, a thrown error, a timeout, a missing policy file: all give BLOCK. The pipeline never throws to its caller.
- **Declarative policies with a small custom evaluator.** We looked at OPA/Rego and Cedar. Neither has REQUIRE_APPROVAL as a native outcome, and both add a new language to review. Our rules are YAML checked against a JSON Schema, evaluated by a deterministic TypeScript engine that loads all four files or refuses to start.
- **Three sources for tenant identity.** The requester's tenant comes from the ticket, the agent's from its registration and the target's from the verified registry. Any mismatch is BLOCK. The Graph client also rejects a token whose `tid` claim differs from the configured tenant.
- **Replay protection.** A request id is reserved once per session before any evaluation, so a resubmitted ALLOW cannot execute twice.

## On AWS

The Workspace is an AWS Amplify Gen 2 app with Amazon Cognito (TOTP MFA, admin-created accounts, no guest access). The gateway runs on AWS Lambda behind an Amazon API Gateway HTTP API. Grants use an AWS KMS HMAC key, evidence and state go to Amazon DynamoDB, secrets to AWS Secrets Manager, and logs to Amazon CloudWatch. The agent host is Amazon EC2 with Amazon Bedrock for the model.

## What runs today

| Part | Status |
|---|---|
| Sessions, Authority Context, Effective Authority, composition, policy engine, grants, tool integrity, gateway pipeline | Built and tested (about 800 tests) |
| Wipe handler | Built, dry-run only |
| vantar-link, MCP server | Built |
| Amplify Workspace sign-in and landing page | Deployed |
| Approval revalidation | Built, in review |
| Gateway pipeline behind the deployed Lambda, DynamoDB stores, read adapters, approval queue UI | In progress |

## What we learned

An independent review of the gateway found a real replay path our tests had missed. Another found that a missing policy file would silently remove BLOCK rules. Both are fixed, and both came from reading the code for ways around a control, not from testing what it should do.

*Next: "From MCP Tool Poisoning to Agent Containment".*
