# Deployment Architecture

Status: proposal v0.1. Nothing is deployed. Component choices come from [aws-reference-architecture](aws-reference-architecture.md).

## 1. Deployment topology

One AWS account, one region (unresolved), two deployment units managed separately.

| Unit | Contents | Tooling (proposed) | Repo |
|---|---|---|---|
| Amplify app | Hosting, Cognito, AppSync and Data, Gateway, Approval resolver, Audit reader, adapters, API Gateway, DynamoDB audit and session tables, KMS key, Secrets Manager secret (empty shell) | Amplify Gen 2 (`defineAuth`, `defineData`, `defineFunction`) plus custom CDK resources in `backend.ts` | `infrastructure/amplify`, `infrastructure/aws` |
| Agent stack | VPC, one public subnet, security group, EC2 instance, instance role, Docker config, log group | CDK (default because Amplify Gen 2 is CDK-based). IaC tool unresolved. | `infrastructure/agent-ec2` |

```mermaid
flowchart TB
    subgraph ACC[AWS account, one region]
        subgraph AMPU[Amplify app: branch main]
            HOST[Amplify Hosting<br/>public amplifyapp.com URL]
            BE[Gen 2 backend stack<br/>Cognito, AppSync, DynamoDB, Lambdas,<br/>API Gateway, KMS, Secrets Manager]
        end
        subgraph VPC[Agent VPC: no NAT, no private link]
            subgraph PUB[Public subnet]
                subgraph EC2[EC2: IMDSv2 required, hop limit 1, no inbound]
                    subgraph NETI[Docker network: agent_internal, internal=true]
                        OC[openclaw container<br/>non-root, read-only rootfs]
                    end
                    subgraph NETE[Docker network: egress]
                        PX[egress-proxy container<br/>domain allowlist]
                    end
                    OC -->|only route| PX
                end
            end
        end
        CWL[CloudWatch Logs]
    end
    OC -. via proxy .-> BR[Bedrock endpoint]
    OC -. via proxy .-> APIGW[API Gateway /mcp]
    PX --> BR
    PX --> APIGW
    PX -. "blocked: not on allowlist" .-x MSA[graph.microsoft.com, login.microsoftonline.com]
    EC2 -.-> CWL
    BE -.-> CWL
```

## 2. Network isolation design

Goal: OpenClaw cannot reach Microsoft APIs or adapters, even if its prompt is hijacked (INV-01).

| Layer | Control | What it stops |
|---|---|---|
| No credentials | The agent container, instance role and EC2 host hold no Microsoft credential and no Secrets Manager access. | Direct Graph use, even if the network is reachable. This is the primary control. |
| Adapter reachability | Adapter Lambdas have no function URL and no API route. Invoke needs IAM credentials the agent does not have. Resource policy lists only the gateway and approval roles. | Direct adapter calls. |
| Docker network | OpenClaw runs on an `internal: true` network with no default route. Its only peer is the egress proxy. | Direct outbound connections from the container. |
| Egress proxy | A proxy container allows only: the `/mcp` API Gateway host, the Bedrock runtime host for the chosen region, and the endpoints required for logging and updates during setup. Everything else is refused and logged. | Exfiltration and calls to Microsoft hosts from the container. |
| Security group | No inbound rules. Egress 443 and 53 only. Management through SSM Session Manager, no SSH, no key pair. | Inbound attacks. |
| IMDS | IMDSv2 required, hop limit 1. Containers on the bridge cannot reach the metadata service. | SSRF and credential theft from metadata. |
| Instance role | Minimal (see [iam-security-model](iam-security-model.md)). | Blast radius if the host is compromised. |

Residual risk: a container escape reaches the host, which has internet egress on 443 from the security group. The host holds no Microsoft credential, so the host cannot call Graph successfully. Domain-level egress filtering for the whole host would need AWS Network Firewall or a NAT-based design, both excluded on cost for the MVP.

Open sub-decision: OpenClaw's Bedrock provider uses the AWS SDK default credential chain (verified in its documentation), so the container needs AWS credentials by one of these options: (1) a host-level model proxy; (2) IMDS hop limit 2 with an instance role limited to `bedrock:InvokeModel` on named models; (3) a Bedrock API key (`AWS_BEARER_TOKEN_BEDROCK`) as a Docker secret, if it can be scoped. The agent-side recommendation (option 3, else 2) is in [openclaw-architecture](../04-agent/openclaw-architecture.md) section 5. The container topology there (`openclaw`, `vantar-link`, `egress-proxy`) refines the single-proxy diagram above.

Lambdas run outside a VPC. That avoids NAT cost and they only need public AWS and Microsoft endpoints.

## 3. Agent to gateway authentication

Proposed: an opaque, per-agent bearer token issued by an admin in the workspace, shown once, stored hashed in the `Agent` table, revocable, bound to `agentId`. It is a Vantar credential with no Microsoft or AWS authority. Refined in [mcp-integration](../04-agent/mcp-integration.md) section 2 (proposal): this long-lived agent token is held only by the `vantar-link` container (Docker secret) and used to create short-lived, ticket-bound session tokens. The OpenClaw container holds no Vantar credential. Alternative: SigV4 signing through a host-level proxy. Unresolved.

## 4. Logging and monitoring design

| Source | Destination | Content | Retention |
|---|---|---|---|
| Gateway, resolver, adapters | CloudWatch Logs (structured JSON) | `requestId`, decision, policy version, latency, error class. No tokens, secrets, or argument values. | Short, for example 14 days (cost). |
| API Gateway access logs | CloudWatch Logs | Source IP, route, status, latency | Same |
| EC2 and containers | CloudWatch Logs via agent or Docker `awslogs` driver | OpenClaw stdout, egress-proxy deny log | Same |
| AuditEvent table | DynamoDB (source of truth for evidence) | Events in [execution-lifecycle](../01-architecture/execution-lifecycle.md) | Kept for the demo period, optional S3 export |
| AWS account activity | CloudTrail event history (management events) | IAM, Lambda, Secrets Manager API activity | Default history. Verify the retention. |

Operational logs are not the audit record. The audit store is DynamoDB (INV-11).

Minimum alarms:
- Count of `BLOCK` decisions above a threshold in 5 minutes.
- Adapter error rate above threshold.
- Egress-proxy denies above threshold (possible agent misbehavior).
- Lambda throttles on the gateway.
- EC2 status check failure.
- AWS Budgets alert on account spend.

A single CloudWatch dashboard in `infrastructure/monitoring` is optional.

## 5. Environments

| Environment | Purpose |
|---|---|
| Developer sandbox | Per-developer Amplify sandbox (`ampx sandbox`). No EC2. Agent simulated with a test client. |
| `main` | The judged public deployment. |

Agent stack is deployed once and stopped between sessions to save cost (see [cost-estimates](cost-estimates.md)).

## 6. Deployment sequence

Each step is a gate. Nothing below is executed by this document. Steps that create resources need explicit approval first.

| # | Step | Gate before moving on |
|---|---|---|
| 0 | Confirm hackathon rules on the Amplify plan, region, Bedrock model, and budget. Create AWS Budgets alert. | Decisions recorded in the decision log. |
| 1 | Connect the repository to Amplify Hosting. Deploy an empty workspace shell. | Public URL loads. |
| 2 | Add Cognito (self sign-up off, groups Admin, Approver, Viewer) and the Data models `Agent` and `Approval`. | Sign-in works. Unauthorized reads fail. |
| 3 | Add custom DynamoDB tables `Session` and `AuditEvent` and the KMS HMAC key. | Role tests show `PutItem` only on `AuditEvent`. |
| 4 | Deploy the Runtime Gateway with API Gateway, with all tools mapped to a stub adapter. | `/mcp` rejects missing or wrong tokens. Scenario 3 returns `BLOCK`. |
| 5 | Deploy the Approval resolver and wire AppSync subscriptions. | Scenario 2 reaches `PENDING`, UI updates in real time, approval executes the stub. |
| 6 | Create the Secrets Manager secret and deploy the real adapters with the Microsoft app registration. | Scenario 1 works end to end against the demo tenant. |
| 7 | Deploy the agent stack: VPC, EC2 (IMDSv2, no inbound), Docker networks, egress proxy. | From the container, Microsoft hosts are unreachable, and `/mcp` is reachable. |
| 8 | Install OpenClaw `Claw-SD-01` with `agent/sd-support` config, using the agent token. | The three scenarios run through the real agent. |
| 9 | Freeze the policy version. Run `tests/security` and the end-to-end suite. | All pass. |
| 10 | Record the demo, then stop the EC2 instance until judging. Start it again before judging. | URL and agent verified before the deadline. |

Rollback: Amplify branch redeploy for application changes. For the agent stack, stop the instance and revoke the agent token in the workspace.
