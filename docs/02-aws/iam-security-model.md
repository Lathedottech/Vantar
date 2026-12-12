# IAM and Security Model (AWS)

Status: proposal v0.1. Policies are described, not written or deployed. Principles: least privilege, one role per component, explicit denies where the agent zone is involved.

## 1. Roles and permissions

| Role | Assumed by | Allowed | Denied or absent |
|---|---|---|---|
| `vantar-gateway-role` | Gateway Lambda | DynamoDB `GetItem`, `UpdateItem` on `Session`. `GetItem` on `Agent`. `PutItem` on `AuditEvent`. AppSync `graphql` mutation on `Approval` only. `lambda:InvokeFunction` on the three adapter ARNs. `kms:GenerateMac` on the grant key. Logs write. | Secrets Manager. `Delete*` and `Update*` on `AuditEvent`. Any Microsoft credential. |
| `vantar-approval-role` | Approval resolver Lambda | Conditional `UpdateItem` on `Approval` (through AppSync data source). `PutItem` on `AuditEvent`. `lambda:InvokeFunction` on the adapters. `kms:GenerateMac`, `kms:VerifyMac`. Logs. | Secrets Manager. `Session` writes. |
| `vantar-adapter-entra-role`, `-intune-role` | Each adapter Lambda | `secretsmanager:GetSecretValue` on its own secret ARN. `kms:VerifyMac`. `PutItem` on `AuditEvent`. Logs. | The other adapter's secret. Invoking other Lambdas. |
| `vantar-adapter-kb-role` | Knowledge base adapter | Read access to the KB source (unresolved). `kms:VerifyMac`. `PutItem` on `AuditEvent`. Logs. | Any secret not its own. |
| `vantar-audit-reader-role` | Audit reader Lambda | `Query`, `GetItem` on `AuditEvent` and its indexes. Logs. | All writes. |
| Cognito groups | Workspace users | `Admin`: manage agents, tokens, view all. `Approver`: resolve approvals. `Viewer`: read. Enforced by AppSync authorization rules. | Self sign-up. Approver rights for the requesting identity. |
| `vantar-agent-instance-role` | EC2 instance profile | `bedrock:InvokeModel` and `InvokeModelWithResponseStream` on named model ARNs. SSM managed instance core (Session Manager). CloudWatch Logs write to its log group. | Secrets Manager, KMS, `lambda:*`, `execute-api:*`, DynamoDB, S3, IAM. |
| CI or deploy identity | Amplify service role, human deployers | Create and update the Vantar stacks only. | Permission to modify the permission boundary. |

## 2. Permission boundary and guardrails

- A permissions boundary policy is attached to every Vantar role. It denies `iam:*` (except `PassRole` for named service roles), `organizations:*`, and `secretsmanager:*` on secrets not tagged `vantar:adapter`.
- Adapters have a Lambda resource policy that lists only `vantar-gateway-role` and `vantar-approval-role` as invokers.
- The `AuditEvent` table is not part of the Amplify Data model, so no AppSync path can write or delete it. Deny `dynamodb:DeleteItem` and `UpdateItem` on it for all Vantar roles.
- Grants signed with KMS HMAC are verified by each adapter before any call. A forged or replayed grant is refused even if a role is misconfigured (defense in depth for INV-06).
- Secrets are never in environment variables, front-end bundles, or logs. The secret ARN is configuration, the value is fetched at runtime.
- Illustrative explicit deny for the instance role: `Deny` on `secretsmanager:*`, `kms:*`, `lambda:*`, `dynamodb:*`, `s3:*` with no exceptions.

Amplify Gen 2 note: granting a function access to an Amplify Data model through `allow.resource` gives it AppSync query and mutate on that model. That is coarser than per-operation IAM, and is accepted for the gateway on `Approval` only because the gateway is a trusted control-plane component.

## 3. Secrets inventory

| Secret | Where held | Read by | Rotation |
|---|---|---|---|
| Microsoft Graph app credential (certificate preferred over client secret, to be decided) | Secrets Manager | `entra-graph` and `intune` adapters | Manual for the MVP. Documented procedure. |
| Agent bearer token | Hash in `Agent` table. Plain value only on the EC2 host. | Gateway (hash compare) | Revoke and reissue in the workspace. |
| Grant signing key | KMS (HMAC key, not exportable) | Gateway, resolver, adapters through `kms:*Mac` | Key rotation policy to decide. |
| OpenClaw configuration secrets | EC2 host file with restricted permissions | OpenClaw | Manual |

## 4. Security risks

| # | Risk | Likelihood in MVP | Mitigation | Residual |
|---|---|---|---|---|
| R1 | Agent token leaks and an attacker calls `/mcp` | Medium | Token authorizes only governed calls, still subject to policy. Revocation. Throttling. Source IP logging. | Attacker can attempt calls within the agent's policy. |
| R2 | Prompt injection makes the agent request a harmful action | High | Policy decides, not the model (ADR-0004). Approval for destructive actions. | Approver must read the target and operation carefully. |
| R3 | Tool poisoning changes tool semantics | Medium | Pinned definition hash. Registry changes need a deploy. | Hash scheme still to be specified. |
| R4 | Approval replay or target swap | Medium | Bound approval, single use conditional write, expiry, revalidation | Low |
| R5 | Over-broad Graph application permissions | High | Smallest set of Graph and Intune permissions per adapter. Review in `docs/03-microsoft/permissions-matrix.md`. The demo tenant only, test device for wipe. | The app registration is powerful. Protect it with the secret controls above. |
| R6 | Host compromise or container escape | Low | No Microsoft credentials on host, IMDSv2, minimal instance role, SSM instead of SSH | Host has internet egress on 443. |
| R7 | Public `/mcp` endpoint abuse or cost spike | Medium | HTTP API throttling, token check first in the handler, Lambda concurrency cap, Budgets alert | No WAF in the MVP. |
| R8 | Amplify Basic allowance pauses the app during judging | Medium | Monitor usage notifications at 50, 80 and 100 percent. Check on judging days. | Needs confirmation of how the allowance applies to the Gen 2 backend. |
| R9 | Audit tampering | Low | Append-only IAM, separate table, optional S3 export with Object Lock | Account administrators can still alter. Out of scope. |
| R10 | Sensitive data in logs | Medium | Structured logging that excludes arguments and tokens. Argument digest instead. | Review in tests. |
| R11 | Gateway Lambda becomes a single point of authority | Medium | Small, tested modules. Decisions are pure functions over the context. Fail closed. | Accepted for the MVP. |
| R12 | Approver identity weakness (shared demo account) | Medium | Separate Cognito users per role, MFA on approver accounts if the plan allows, requester cannot approve | Demo accounts for judges must be short-lived. |
