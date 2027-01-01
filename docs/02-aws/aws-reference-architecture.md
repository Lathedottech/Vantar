# AWS Reference Architecture

Status: proposal v0.1 for the hackathon MVP. Nothing is deployed. Compute choices below are proposals until recorded as ADRs (the decision log lists "final AWS compute choices" as unresolved).

Related: [services matrix](aws-services-matrix.md), [deployment](deployment-architecture.md), [IAM and risks](iam-security-model.md), [costs](cost-estimates.md). Logical design: [system architecture](../01-architecture/system-architecture.md).

## 1. Design principles

- **Modular monolith first.** One Runtime Gateway Lambda runs identity, integrity, authority evaluation, composition and policy as in-process modules (`services/*` packages). Separate deployables exist only where a security boundary requires it: the execution adapters and the approval resolver.
- **Adapters are the only holders of Microsoft credentials.** Each adapter is its own Lambda with its own role and secret. It has no URL and no API route. Only Lambda `Invoke` from named roles can reach it (ADR-0002, ADR-0003).
- **No request waits for a human.** Approvals are asynchronous (section 4).
- **Serverless where the load is bursty, one EC2 where state is required.** OpenClaw needs a persistent runtime, so it runs on one EC2 instance in Docker.
- **Amplify Gen 2 owns the application layer** (hosting, Cognito, AppSync, Data, functions). Resources Amplify does not model are added as custom CDK resources in the same backend.

## 2. Architecture diagram

```mermaid
flowchart LR
    subgraph Users[Humans]
        AN[Analyst / Approver browser]
    end

    subgraph AMP[Amplify Gen 2 app]
        FE[React workspace<br/>Amplify Hosting]
        COG[Cognito user pool<br/>groups: Admin, Approver, Viewer]
        APPS[AppSync API<br/>Agent, Approval models]
    end

    subgraph VAN[Vantar backend: same region]
        APIGW[API Gateway HTTP API<br/>/mcp]
        GW[Lambda: Runtime Gateway<br/>identity, integrity, authority,<br/>policy, grant issue]
        APR[Lambda: Approval resolver]
        AUR[Lambda: Audit reader]
        subgraph ADP[Execution adapters: Lambda, no URL]
            A1[entra-graph]
            A2[intune]
            A3[knowledge-base]
        end
        DDB[(DynamoDB<br/>Agent, Approval,<br/>Session, AuditEvent)]
        SM[(Secrets Manager<br/>Graph credential)]
        KMS[KMS HMAC key<br/>grant signing]
        S3[(S3 evidence archive<br/>optional)]
        CW[CloudWatch Logs<br/>and alarms]
    end

    subgraph AG[Agent zone: EC2 + Docker]
        OC[OpenClaw Claw-SD-01]
    end

    BR[Amazon Bedrock]
    MS[Entra ID / Graph / Intune]

    AN --> FE --> COG
    FE --> APPS
    APPS --> APR
    APPS --> AUR
    OC -->|MCP over HTTPS, agent token| APIGW --> GW
    OC -->|InvokeModel| BR
    GW --> DDB
    GW -->|create approval| APPS
    GW -->|Invoke with grant| ADP
    APR -->|Invoke with grant| ADP
    APR --> DDB
    GW & APR --> KMS
    ADP --> KMS
    A1 & A2 --> SM
    A1 & A2 --> MS
    ADP --> DDB
    AUR --> DDB
    DDB -.optional export.-> S3
    GW & APR & ADP -.-> CW
    OC -. "no credentials, no route" .-x MS
```

## 3. Request and data flow (ALLOW path)

```mermaid
sequenceDiagram
    autonumber
    participant OC as OpenClaw (EC2)
    participant AG as API Gateway
    participant GW as Gateway Lambda
    participant D as DynamoDB
    participant K as KMS
    participant AD as Adapter Lambda
    participant MS as Microsoft Graph / Intune

    OC->>AG: POST /mcp tools/call (Bearer agent token)
    AG->>GW: proxy event (throttled)
    GW->>D: read Session, Agent (token hash check)
    GW->>GW: integrity, authority, composition, policy
    GW->>D: PutItem AuditEvent (decision)
    GW->>K: GenerateMac(grant claims)
    GW->>AD: Lambda Invoke (requestId, op, target, grant)
    AD->>K: VerifyMac(grant); check binding and expiry
    AD->>MS: Graph call (credential from Secrets Manager)
    AD->>D: PutItem AuditEvent (execution)
    AD-->>GW: minimized result
    GW-->>OC: result + decisionId
```

All steps on this path complete inside one short request. API Gateway HTTP API has a hard integration timeout (30 s, verify against current quotas), so the design relies on short synchronous work only.

## 4. Approval flow without holding an HTTP request open

`REQUIRE_APPROVAL` returns to the agent immediately with a pending state. The human decision happens later in a separate request from the workspace. Execution happens on the approval path, not on an agent retry.

```mermaid
sequenceDiagram
    autonumber
    participant OC as OpenClaw
    participant GW as Gateway Lambda
    participant AS as AppSync
    participant UI as Workspace (Approver)
    participant AR as Approval resolver Lambda
    participant D as DynamoDB
    participant AD as Adapter Lambda

    OC->>GW: tools/call intune.device.wipe
    GW->>GW: decision = REQUIRE_APPROVAL
    GW->>AS: mutation createApproval (IAM auth) status=PENDING
    AS->>D: write Approval (bound: requestId, op, target, argsDigest, expiresAt)
    AS-->>UI: subscription event (real time)
    GW-->>OC: PENDING {approvalId, retryAfterSeconds}  (HTTP 200, under 1 s)
    Note over OC: Agent ends the turn or polls later.<br/>No connection is held.
    UI->>AS: mutation resolveApproval(approve)
    AS->>AR: resolver
    AR->>D: conditional update PENDING to APPROVED<br/>(not expired, approver is not requester)
    AR->>AR: revalidate policy with fresh context
    AR->>AD: Invoke with grant bound to approval
    AD-->>AR: result
    AR->>D: write status=EXECUTED, minimized result, AuditEvents
    AS-->>UI: subscription event
    OC->>GW: tools/call vantar.approval.status(approvalId)
    GW->>D: read Approval
    GW-->>OC: EXECUTED + minimized result (or REJECTED / EXPIRED)
```

Design points:
- The agent holds no long connection. It polls a Vantar status tool with short requests. How OpenClaw resumes work (heartbeat, scheduled check, or a ticket event) depends on the unresolved OpenClaw integration mechanism.
- Approval expiry is checked on every read and in the conditional write. DynamoDB TTL only removes old items, and its deletion can lag, so it is never the enforcement mechanism.
- The approval write goes through AppSync, not directly to DynamoDB, so subscriptions fire. A direct DynamoDB write does not publish a subscription event.
- A single conditional update moves `PENDING` to `APPROVED` once. A second approval click or a replay fails (INV-04).
- The agent never resubmits arguments after approval, so it cannot alter them. The stored digest is checked again at execution.

## 5. Data stores

| Store | Access path | Contents | Notes |
|---|---|---|---|
| `Agent` | Amplify Data (AppSync) | Agent id, status, token hash, allowed tool ids | Admin-managed. Token stored as a hash only. |
| `Approval` | Amplify Data (AppSync), subscriptions on | Bound request, status, expiry, approver, minimized result | Real-time source for the workspace. |
| `Session` | Plain DynamoDB, gateway only | sessionId, agentId, taskId, delegated identity, `sessionCapabilities`, TTL | Not exposed through AppSync. |
| `AuditEvent` | Plain DynamoDB, append-only | Events from [execution-lifecycle](../01-architecture/execution-lifecycle.md) | Writers get `PutItem` only. Reads go through the audit reader. |
| Tool registry | Bundled manifest in the gateway artifact | Approved tool definitions and hashes | Changes require review and deploy (ADR-0005). |
| Policies | Bundled `policies/` files, version = commit id | Deterministic rules | Deploy-time immutable. The workspace shows version metadata. |

All tables use on-demand billing and encryption at rest with AWS-managed keys. Point-in-time recovery for `AuditEvent` is optional.

## 6. Mandatory versus optional

| Tier | Services |
|---|---|
| Mandatory for the MVP | Amplify Hosting and Gen 2 backend, Cognito, AppSync, DynamoDB, API Gateway HTTP API, Lambda, EC2 with Docker, Bedrock, IAM, Secrets Manager, CloudWatch Logs, KMS (grant signing) |
| Optional hardening | S3 evidence archive, DynamoDB PITR, CloudWatch alarms beyond the minimum, Budgets alert (recommended), VPC endpoint for Bedrock |
| Deliberately excluded | Step Functions, ECS or Fargate, NAT Gateway, AWS WAF, Network Firewall, SQS or EventBridge. Reasons are in the [services matrix](aws-services-matrix.md). |

## 7. Open points

1. Whether the Amplify "Basic" plan covers the Gen 2 backend components (Cognito, AppSync, DynamoDB, Lambda) the way the hackathon rules intend. See [cost estimates](cost-estimates.md), section 2.
2. Region, and Bedrock model and model access for that region. Region: eu-central-1 (B-003). Model proposed in C-002: Claude Haiku 5.5 through the EU inference profile ([bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md)).
3. Agent credential for the gateway: opaque bearer token (proposed) or SigV4 through a host-level proxy.
4. Knowledge Base source. Proposed in C-002: static Markdown articles packaged with the adapter, so the adapter needs no data access or credential ([bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md) section 3).
5. IaC tool for the EC2 stack. CDK is the default because the Amplify Gen 2 backend is CDK-based.
