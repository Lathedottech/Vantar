# Adapter infrastructure and IAM checks (B-011)

Status: proposed in B-011, awaiting Team A review (`needs-approval`). Nothing below exists in AWS until the pull request is merged, because a merge deploys. Built on B-007 (KMS key, `AuditEvent` table); merge B-007 first.

Code: [`amplify/adapters/adapter-infrastructure.ts`](../../amplify/adapters/adapter-infrastructure.ts), [`amplify/functions/adapters/`](../../amplify/functions/adapters/), [`amplify/backend.ts`](../../amplify/backend.ts). Roles: [IAM security model](iam-security-model.md) section 1. Registrations: [permissions matrix](../03-microsoft/permissions-matrix.md).

## 1. What B-011 creates

| Adapter Lambda | Secret (empty, filled in A-023) | Operations (later, B-033 and B-034) |
|---|---|---|
| `vantar-adapter-entra-read` | `vantar-acme-entra-read` | `entra.user.get`, `entra.user.authMethods.list` |
| `vantar-adapter-intune-read` | `vantar-acme-intune-read` | `intune.device.list`, `intune.device.get` |
| `vantar-adapter-intune-wipe` | `vantar-acme-intune-wipe` | `intune.device.wipe` |
| `vantar-adapter-kb` | none (D-037, static articles) | `kb.search` |

- Each Lambda has its own role. Until B-033 and B-034 replace it, the handler is a placeholder that refuses every request (`DENIED`, `OPERATION_NOT_ALLOWED`, `dry-run`). It reads no secret and calls nothing.
- Secrets hold `{"status":"EMPTY"}`, which is not a credential. They are kept if the stack is deleted, because they will hold certificate keys. Team A puts each key in its own secret in A-023, outside the repository.
- No function URL is created.
- Cost: 3 secrets at 0.40 USD per month each. The Lambdas cost nothing while idle.

## 2. Permissions per adapter role

| Permission | Scope |
|---|---|
| `secretsmanager:GetSecretValue` | Its own secret only. The KB adapter has none |
| `kms:VerifyMac` | The grant key. No adapter gets `kms:GenerateMac`, so no adapter can sign a grant |
| `dynamodb:PutItem`, `dynamodb:Query` | `AuditEvent` (B-007, B-013). Updates and deletes are denied by the table policy |
| CloudWatch Logs | Its own log group (Amplify default) |
| `lambda:*` | None. An adapter cannot invoke any function |

## 3. Who can invoke an adapter

- The gateway role gets `lambda:InvokeFunction` on the four adapters (identity policy).
- Each adapter's function policy has one statement: invoke by the gateway role.
- The approval resolver role is added when it exists (B-012).
- The agent runs on EC2 (C-004) and its instance role has no Lambda permission. The IAM security model adds an explicit deny on `lambda:*` for it.

What actually stops other callers inside the account is the identity side: only the gateway role holds the invoke permission. A same-account principal with its own `lambda:InvokeFunction` allow could still call an adapter, because a function policy cannot deny. AdministratorAccess is such a principal, and it is for one-time setup only. Even then, the adapter refuses without a valid grant (A-018), and only the gateway and resolver can sign grants. The simulation below checks the roles Vantar creates.

## 4. Policy simulation

Script: [`scripts/aws/simulate-adapter-iam.mjs`](../../scripts/aws/simulate-adapter-iam.mjs). It is read-only. It finds the tagged resources (`vantar:adapter`, `vantar:role=gateway`), then runs `aws iam simulate-principal-policy` for each check. The `AuditEvent` checks include the table policy.

```
node scripts/aws/simulate-adapter-iam.mjs --profile vantar --out docs/02-aws/evidence/b-011-iam-simulation.md
```

- Run it with the ReadOnly profile (`vantar`). Vantar-Developer has no `iam:SimulatePrincipalPolicy` (checked 2026-12-31). ReadOnly has it.
- Checks: the gateway can invoke each adapter. No adapter can invoke any adapter. Each adapter can read its own secret and no other. Gateway and adapters cannot `UpdateItem` or `DeleteItem` on `AuditEvent`. Add `--agent-role-arn` once C-004 has created the agent role.
- Exit code 0 means every check is as expected. The result log holds role and resource names, never ARNs or the account id.
- Results: not run yet. They are recorded after the first deploy of this change.

## 5. Tests

`npm test` covers:

- `amplify/adapters/adapter-infrastructure.test.ts`: synthesizes adapters, gateway, secrets and storage. Checks three secrets, created empty. Each adapter reads only its own secret, verifies but never signs, has no Lambda permission and no update or delete on `AuditEvent`. Only the gateway invokes. One function-policy statement per adapter, naming the gateway role. No function URL. The tags are present.
- `amplify/functions/adapters/handler.test.ts`: the placeholder refuses everything and echoes only a valid request id.
- `scripts/checks/adapter-iam-checks.test.mjs`: the simulation asks the right questions and fails on anything but a clear allow or deny.
