# Data models, tables and permission matrix (B-007)

Status: proposed in B-007, awaiting Team A review (`needs-approval`). Nothing below exists in AWS until the B-007 pull request is merged to `main`, because a merge deploys.

Code: [`amplify/data/resource.ts`](../../amplify/data/resource.ts) (AppSync models), [`amplify/storage/vantar-storage.ts`](../../amplify/storage/vantar-storage.ts) (tables, key, grant functions). Contracts: [`vantar-contracts.schema.json`](../../packages/contracts/schemas/vantar-contracts.schema.json), [api-contracts](../05-engineering/api-contracts.md) section 4. Roles: [IAM security model](iam-security-model.md) section 1.

## 1. What B-007 creates

| Resource | Kind | Key | Settings |
|---|---|---|---|
| `Agent` | Amplify Data model (AppSync, DynamoDB) | `agentId` | Fields `agentId`, `tenantId`, `status`. No token field |
| `Ticket` | Amplify Data model | `ticketId` | Fields equal the `Ticket` contract, `tenantId` included (D-071) |
| `Approval` | Amplify Data model | `approvalId` | Fields equal `ApprovalRecord`. Index `status` + `requestedAt` (`listApprovalsByStatus`, for the B-021 queue) |
| `Session` | DynamoDB table, stack `vantar-storage` | `sessionId` | On demand, encrypted (AWS owned key), TTL on `ttl` (epoch seconds) |
| `AuditEvent` | DynamoDB table, stack `vantar-storage` | `requestId` + `sequence` | On demand, encrypted, point-in-time recovery, deletion protection, kept on stack deletion. Index `bySession` (`sessionId` + `occurredAt`). Table policy below |
| `alias/vantar-grant-hmac` | KMS key | | `HMAC_256`, `GENERATE_VERIFY_MAC`, not exportable, kept on stack deletion |

`Session` and `AuditEvent` are not Amplify Data models, so AppSync has no resolver that can reach them ([IAM security model](iam-security-model.md) section 2).

## 2. Signed-in users (Cognito groups, through AppSync)

| Model | Admin | Approver | Viewer |
|---|---|---|---|
| `Agent` | create, update, read | none | read |
| `Ticket` | read | read | read |
| `Approval` | read (includes subscriptions) | read (includes subscriptions) | read (includes subscriptions) |

- Nobody can delete through AppSync. No model has public, guest or owner rules.
- `Approval` is created by the gateway and resolved by `resolveApproval` (B-012). Both run as backend functions, not as a user. B-012 adds that mutation.
- `Ticket` is filled by the ticket source, never by the agent (D-071). B-007 adds no write path for it.
- `operation` and `target.type` are strings in GraphQL, because GraphQL enum values cannot contain `.` or `-` (`intune.device.wipe`, `kb-query`). The writers validate them against the contract enums.

## 3. Backend roles (IAM, through the grant functions)

| Role (IAM security model) | `AuditEvent` | `Session` | Grant key |
|---|---|---|---|
| Gateway | `PutItem`, `Query` (`grantAuditAppend`) | `GetItem`, `PutItem`, `UpdateItem` (`grantSessionAccess`) | `kms:GenerateMac` (`grantGrantSigning`) |
| Approval resolver | `PutItem`, `Query` | none | `kms:GenerateMac` |
| Adapters | `PutItem`, `Query` | none | `kms:VerifyMac` only (`grantGrantVerification`) |
| Audit reader | `GetItem`, `Query` (`grantAuditRead`) | none | none |

`PutItem` is the only write any role gets on `AuditEvent`. Writers also get `Query` on the table (not its index): the B-013 writer reads the request's chain to set `sequence` and `prevEventHash` before it writes. No role gets these grants in B-007. The deployed gateway is still the B-010 stub and uses no table. Each role gets its grants when its Lambda is hosted.

## 4. Append-only audit

- The `AuditEvent` table policy denies `UpdateItem`, `DeleteItem`, `BatchWriteItem`, `PartiQLUpdate` and `PartiQLDelete` to every principal in the account, administrators included. An IAM allow cannot override an explicit deny. Transactions are checked against the same item actions, so a transaction cannot update or delete either.
- `BatchWriteItem` is denied as a whole because it can carry deletes. The B-013 writer uses `PutItem`.
- Limit: `PutItem` can replace an item that has the same key. The writer must use the condition `attribute_not_exists(requestId)`. A replaced event also breaks the hash chain, which the B-013 verifier reports.
- An administrator could remove the table policy (`dynamodb:PutResourcePolicy`). That change is visible in CloudTrail and in CloudFormation drift.

## 5. Agent token material

`Agent` has no token field, so AppSync can never return one. The token hash is written by the token Lambda (B-017, or an admin script if B-017 is cut) as an extra attribute on the `Agent` item, and read by the gateway with `GetItem`. AppSync returns only the fields the GraphQL schema declares.

## 6. Cost

KMS key: 1 USD per month, plus requests. DynamoDB on demand and AppSync: cents at demo volume. Point-in-time recovery on `AuditEvent`: billed per GB, negligible at this size.

## 7. Checks

`node --test "amplify/**/*.test.ts"` (part of `npm test`):

- `amplify/data/resource.test.ts`: `Ticket` and `Approval` fields equal the contract fields and their required flags. `Agent` has no token field. Group rules are as in section 2, with no public or owner rule.
- `amplify/storage/vantar-storage.test.ts`: synthesizes the storage stack with all four roles. No role has an audit-changing action or a wildcard on `AuditEvent`. The table policy denies the five actions to `*`. Table settings, TTL and HMAC key spec as in section 1. Adapters can verify but not sign.
