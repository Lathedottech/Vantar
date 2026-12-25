# Amplify Deployment (B-004)

Status: deployed 2026-12-24. Section 7 holds the verified record. Sections 1 to 6 are the procedure, corrected after the first deploy.

Related: [deployment-architecture](deployment-architecture.md), [cost-estimates](cost-estimates.md) section 2, [iam-security-model](iam-security-model.md).

## 1. Before the first deploy

| Check | Status |
|---|---|
| Region decided: `eu-central-1` (Frankfurt, where Identity Center runs and Bedrock models are available) | Done. Confirmed by the owner, see [cost-estimates](cost-estimates.md) section 6. |
| AWS Budgets alert exists on the account | Done. Budget `Vantar-Hackathon`, amount and alerts in [cost-estimates](cost-estimates.md) section 6. |
| BCU question answered (Cognito, AppSync, DynamoDB against the Basic allowance) | Open. See section 8. |
| Deploying identity uses the Vantar-Developer role, not ReadOnly or AdministratorAccess | Partly. The CDK bootstrap needed the administrator profile, once. Builds run on the app's own service role. |
| Amplify app is connected to the GitHub repository | Done. Repository `Lathedottech/Vantar`, branch `main`. |

## 2. What this task creates

| Resource | Created by | Notes |
|---|---|---|
| Amplify app with Hosting on branch `main` | Connecting the repository in the console | Serves `apps/workspace` (placeholder shell). |
| Cognito user pool, groups `Admin`, `Approver`, `Viewer` | `amplify/auth/resource.ts` through `ampx sandbox` or the pipeline | Self sign-up disabled in `amplify/backend.ts`. |
| CloudFormation stacks for the above | Amplify | Delete through the console or `ampx sandbox delete` when no longer needed. |

No AppSync data models, DynamoDB tables, Lambda functions or KMS keys are created here. Those belong to B-007 and later tasks.

## 3. Local checks (no AWS calls)

```
npm install --ignore-scripts
npm run typecheck
npm test
```

`npm ci` is not used yet. `package-lock.json` is out of sync with the Amplify dependencies, so `npm ci` fails. The CI workflow and `amplify.yml` use `npm install` for the same reason (see section 8).

## 4. Deploy

Developer sandbox, for testing only:

```
$env:AWS_PROFILE = "vantar-dev"
npx ampx sandbox
```

Shared deployment: the app is connected to `main` with branch auto-build on, so every merge to `main` builds and deploys the backend and the front end, using `amplify.yml`. A merge is therefore a deployment. Resources a PR adds (for example the gateway API in B-010) are created at merge, so get the owner's approval before merging it.

## 5. Demo accounts (judges and reviewers)

- Accounts are created by an Admin, not by self sign-up.
- Use one account per role (`Admin`, `Approver`, `Viewer`). Do not share one account between people.
- Set a short expiry in the record of who holds which account, and delete the account after judging.
- MFA is on for the whole user pool, with authenticator-app codes (TOTP) only. SMS and email codes are not configured. Every account must enroll an authenticator app at its first sign-in, so give each judge short written instructions with their account.
- Create an account with the CLI, for example:

```
aws cognito-idp admin-create-user --user-pool-id <pool-id> --username <email> --user-attributes Name=email,Value=<email> Name=email_verified,Value=true --profile vantar-dev
aws cognito-idp admin-add-user-to-group --user-pool-id <pool-id> --username <email> --group-name Viewer --profile vantar-dev
```

Whether the Vantar-Developer role may manage Cognito users is not verified. If a command is denied, ask the administrator to run it. Do not widen the Developer role for this.

- Store the temporary passwords outside the repository. Never write them into a document, issue or chat.
- Delete accounts after judging:

```
aws cognito-idp admin-delete-user --user-pool-id <pool-id> --username <email> --profile vantar-dev
```

## 6. Rollback

Redeploy the previous commit from the Amplify console. For the sandbox, run `npx ampx sandbox delete`.

## 7. Deployment record (2026-12-24)

Checked from the CLI with the Vantar-Developer role, read-only, and by requesting the public URL. Nothing was changed to take these readings.

| Item | Value |
|---|---|
| App | `Vantar`, id `dcgo7jg7xy7mh`, region `eu-central-1`, platform WEB |
| Source | `Lathedottech/Vantar`, production branch `main`, branch auto-build on |
| Service role | `AmplifyServiceRole-Vantar`, a dedicated role. Builds do not use a human login. |
| Public URL | `https://main.dcgo7jg7xy7mh.amplifyapp.com/` |
| Last deploy | 2026-12-24 19:01 (+01:00), status SUCCEED, built commit `e9b9967` |
| Build history | 5 builds. #1 and #2 failed (account setup and IAM, see below). #3, #4 and #5 succeeded. |

| Check | Result |
|---|---|
| Public URL returns the shell page | HTTP 200 |
| Security headers from `customHttp.yml` | Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options, Content-Security-Policy and Referrer-Policy are all present |
| Self sign-up disabled | Yes. Only administrators create users. |
| Password policy | Minimum 12 characters, with lower case, upper case, numbers and symbols |
| MFA | On, authenticator app only (SMS and email not configured) |
| Groups | `Admin`, `Approver`, `Viewer` exist |
| Unauthenticated identities | Not allowed in the identity pool |
| Backend stacks | Amplify auth stacks are CREATE_COMPLETE and UPDATE_COMPLETE |

Not verified:
- Permissions of `AmplifyServiceRole-Vantar`. The Developer role cannot read IAM.
- Signing in with an admin-created user. The shell has no sign-in screen yet. B-016 adds it.
- The BCU allowance question (section 8).

Account setup incident, for the record. The first Amplify setup ran as Vantar-Developer, which cannot create IAM roles, so the CDK bootstrap stack (`CDKToolkit`) failed and rolled back several times. An administrator deleted the failed stacks and ran the CDK bootstrap once. The other stacks in the account (SAM projects, not CDK) do not use the bootstrap, which was checked first. `CDKToolkit` is now healthy and Amplify needs it. Do not delete it.

## 8. Open items and risks

| Item | Detail | Owner |
|---|---|---|
| BCU allowance | Whether Cognito, AppSync and DynamoDB count toward the Basic 100 BCU-hours is still unanswered (AWS Support). Section 2 of [cost-estimates](cost-estimates.md). | B |
| Lock file | `package-lock.json` is out of sync with the Amplify dependencies. The build and CI use `npm install`, so builds are not reproducible. Regenerate the lock, then return to `npm ci`. | B |
| A merge deploys | Branch auto-build is on. Merging to `main` creates whatever the PR adds. Get the owner's approval before merging a PR that adds resources (B-010). | B, owner |
| Judges and scoring | MFA is on and accounts are admin-created, so the AI scoring system cannot sign in. The submission needs a public page that works without sign-in (B-025). Human judges need an account and authenticator-app instructions. Decide the demo access plan before B-028. | B, A |
| Default domain | `dcgo7jg7xy7mh.amplifyapp.com` without the `main.` prefix returns 404. Publish the `main.` URL. | B |
| Shared account | `breachsim-demo` and `tactiscout-dev` live in the same account and region. Do not touch them. | all |
