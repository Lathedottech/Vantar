# Amplify Deployment (B-004)

Status: draft, 2026-12-16. Not deployed yet. Deploy steps need the owner's go-ahead and the checks in section 1.

Related: [deployment-architecture](deployment-architecture.md), [cost-estimates](cost-estimates.md) section 2, [iam-security-model](iam-security-model.md).

## 1. Before the first deploy

| Check | Status |
|---|---|
| Region decided with Team A (proposed: `eu-central-1`, Frankfurt, where Identity Center runs and Bedrock models are available) | Open |
| AWS Budgets alert exists on the account | Open (not confirmed from ReadOnly role) |
| BCU question answered (Cognito, AppSync, DynamoDB against the Basic allowance) | Open |
| Deploying identity uses the Vantar-Developer role, not ReadOnly or AdministratorAccess | To do |
| Amplify app is connected to the GitHub repository by its owner in the Amplify console | To do |

## 2. What this task creates

| Resource | Created by | Notes |
|---|---|---|
| Amplify app with Hosting on branch `main` | Connecting the repository in the console | Serves `apps/workspace` (placeholder shell). |
| Cognito user pool, groups `Admin`, `Approver`, `Viewer` | `amplify/auth/resource.ts` through `ampx sandbox` or the pipeline | Self sign-up disabled in `amplify/backend.ts`. |
| CloudFormation stacks for the above | Amplify | Delete through the console or `ampx sandbox delete` when no longer needed. |

No AppSync data models, DynamoDB tables, Lambda functions or KMS keys are created here. Those belong to B-007 and later tasks.

## 3. Local checks (no AWS calls)

```
npm ci
npm run typecheck
npm test
```

## 4. Deploy

Developer sandbox, for testing only:

```
$env:AWS_PROFILE = "vantar"
npx ampx sandbox
```

Shared deployment on `main` runs from the Amplify console after the repository is connected. It uses `amplify.yml`.

## 5. Demo accounts (judges and reviewers)

- Accounts are created by an Admin, not by self sign-up.
- Use one account per role (`Admin`, `Approver`, `Viewer`). Do not share one account between people.
- Set a short expiry in the record of who holds which account, and delete the account after judging.
- Create an account with the CLI, for example:

```
aws cognito-idp admin-create-user --user-pool-id <pool-id> --username <email> --user-attributes Name=email,Value=<email> Name=email_verified,Value=true --profile vantar
aws cognito-idp admin-add-user-to-group --user-pool-id <pool-id> --username <email> --group-name Viewer --profile vantar
```

- Store the temporary passwords outside the repository. Never write them into a document, issue or chat.
- Delete accounts after judging:

```
aws cognito-idp admin-delete-user --user-pool-id <pool-id> --username <email> --profile vantar
```

## 6. Rollback

Redeploy the previous commit from the Amplify console. For the sandbox, run `npx ampx sandbox delete`.
