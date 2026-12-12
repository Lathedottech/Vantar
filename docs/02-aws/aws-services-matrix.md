# AWS Services Matrix

Status: proposal v0.1. Tier: M = mandatory for the MVP, O = optional, X = excluded for the MVP.

## 1. Responsibility matrix

| Service | Tier | Responsibility in Vantar | Does not do | Why this service |
|---|---|---|---|---|
| AWS Amplify Gen 2 | M | Hosts the React workspace on a public URL. Defines auth, data and functions as code. Branch deploys. | Does not host OpenClaw. Does not cover EC2 or Bedrock cost. | Hackathon platform requirement. |
| Amazon Cognito | M | Authenticates admins, approvers and viewers. Groups drive authorization in AppSync. | Does not authenticate the agent. | Native to Amplify Gen 2. Self sign-up disabled. |
| AWS AppSync | M | Workspace API and real-time approval updates (subscriptions). Receives approval creation from the gateway via IAM auth. | Not the agent's entry point. | Subscriptions without custom WebSocket code. |
| Amazon API Gateway (HTTP API) | M | Public `/mcp` entry for the agent. Throttling, access logs, stable URL. | Does not hold decision logic. | Cheaper than REST API, enough for a Lambda proxy. A Lambda Function URL is the fallback if API Gateway adds friction, at the cost of throttling controls. |
| AWS Lambda: Runtime Gateway | M | MCP endpoint, session and identity checks, tool integrity, authority evaluation, composition, policy, grant issue, audit write. | Holds no Microsoft credentials. | One deployable keeps latency and cost low. Modules stay separate in code. |
| AWS Lambda: Approval resolver | M | Approve or reject, atomic state change, revalidation, execution through the adapter. | Does not accept calls from the agent. | Isolated from the agent-facing gateway. |
| AWS Lambda: Execution adapters (3) | M | `entra-graph`, `intune`, `knowledge-base`. Verify grant, call the target, write audit, minimize result. | No policy logic. No URL or route. | Per-adapter role and secret (INV-06). |
| AWS Lambda: Audit reader | M | Read-only audit queries for the workspace. | No writes. | Keeps audit write path separate from reads. |
| Amazon DynamoDB | M | `Agent`, `Approval` (via Amplify Data), `Session`, `AuditEvent` (custom tables). | No relational queries. | Serverless, on-demand billing, fits access patterns. |
| Amazon EC2 + Docker | M | One persistent instance for OpenClaw `Claw-SD-01`. | Does not run Vantar services. | OpenClaw is a long-running independent runtime. |
| Amazon Bedrock | M | Model inference for the agent. | Does not decide authority (ADR-0004). | AWS-native, IAM-authenticated. Model and region unresolved. |
| AWS IAM | M | Per-component roles, permission boundary, resource policies on adapters. | | See [iam-security-model](iam-security-model.md). |
| AWS Secrets Manager | M | The Microsoft Graph credential read only by the Entra and Intune adapters. | Not used for agent tokens (stored hashed in DynamoDB). | Rotation and per-secret IAM. About one to three secrets. |
| AWS KMS (HMAC key) | M | Sign and verify grants, so adapters can check a grant came from the control plane. | | Key material never leaves KMS. Fallback: HMAC secret in Secrets Manager. |
| Amazon CloudWatch Logs | M | Operational logs, metrics, a small set of alarms. | Not the audit record. | Default for Lambda and EC2. Set short retention. |
| Amazon S3 | O | Evidence archive: exported audit and approval records, with Object Lock if needed. | Not on the request path. | Add only if the demo needs durable evidence beyond DynamoDB. |
| AWS Budgets | O (recommended) | Spend alert for the account. | | EC2 and Bedrock are not free-tier covered by Amplify. |
| Interface VPC endpoint for Bedrock | O | Keeps model traffic off the public internet. | | Hourly cost per endpoint per AZ. Skip for MVP. |
| AWS Step Functions | X | | | Approval state is one conditional DynamoDB update. No orchestration needed. |
| Amazon ECS / Fargate | X | | | One agent instance. Lambda covers the backend. |
| NAT Gateway | X | | | Hourly and data charges. The EC2 instance uses a public subnet with no inbound rules. Lambdas run outside a VPC. |
| AWS WAF / Network Firewall | X | | | Added cost. API Gateway throttling and token auth are the MVP controls. Revisit after the hackathon. |
| SQS / EventBridge | X | | | Adapter calls are short and synchronous. |
| Bedrock AgentCore | X | | | Vantar governs OpenClaw, it does not replace it. |

## 2. Component to repository mapping

| Deployable | Repo location |
|---|---|
| Workspace (Amplify Hosting) | `apps/workspace`, `infrastructure/amplify` |
| Runtime Gateway Lambda | `services/runtime-gateway` (imports `authority-engine`, `policy-engine`, `mcp-server`, `packages/*`) |
| Approval resolver Lambda | `services/approval-service` |
| Adapter Lambdas | `services/execution-adapters/*` |
| EC2 stack and Docker config | `infrastructure/agent-ec2`, `apps/agent-host`, `agent/sd-support` |
| Custom CDK resources | `infrastructure/aws` |
| Dashboards, alarms | `infrastructure/monitoring` |

## 3. Billing note

Amplify plan allowances apply to Amplify. EC2, Bedrock, Secrets Manager, KMS, API Gateway, CloudWatch and S3 bill at their own rates unless covered by AWS Free Tier credits or their own free allowances. See [cost-estimates](cost-estimates.md).
