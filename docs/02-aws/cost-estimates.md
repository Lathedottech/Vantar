# Cost Estimates

Status: proposal v0.1. Date checked: 2026-12-11.

This document records verified facts and cost drivers. It does not state dollar totals for services where I did not retrieve a current price. Fill the "unit price" column from the AWS Pricing Calculator for the chosen region before committing.

## 1. What the Amplify Free Tier does and does not cover

- Amplify pricing page: the Basic plan is free, includes up to 25 apps and 2 backends, and "you are never billed for Amplify on Basic". When an allowance runs out, that part pauses until the next month.
- The same page states that other AWS services used by an app, such as S3 or Bedrock, bill at their own rates.
- EC2, Bedrock, API Gateway, Secrets Manager, KMS and CloudWatch are therefore not covered by Amplify Basic.
- Separate from Amplify, a new AWS account on the Free plan receives up to $200 in credits over 6 months (an initial $100, plus up to $100 for exploring services). The account closes after 6 months or when credits run out, whichever comes first, unless upgraded to the Paid plan. The free-tier page lists EC2, S3, DynamoDB and Bedrock as available on the Free plan.

## 2. Open concern: how the Basic plan maps to the Gen 2 backend

Source: Amplify pricing page, https://aws.amazon.com/amplify/pricing/, read 2026-12-14 (task B-003).

Facts from that page:
- Backend capacity is metered in BCUs (Backend Capacity Units), per second. The page says backend compute covers "your PostgreSQL database, data API, and authentication".
- While awake, a backend uses at least 0.5 BCU. It is awake while it serves traffic and for 5 minutes after the last request. It sleeps at 0 BCU otherwise.
- Basic allowance: 100 BCU-hours per backend. At 0.5 BCU, that is about 200 awake hours per month, per backend.
- When the Basic compute allowance runs out, compute pauses until next month. Server-rendered pages and database queries then return errors.
- Basic content delivery pauses at its allowance, so the site stops serving until next month.
- Notifications arrive at 50, 80 and 100 percent of the allowance.
- Basic is free, up to 25 apps and 2 backends. Other AWS services used by the app bill at their own rates.

Open question: the page names PostgreSQL, data API and authentication. This design uses Cognito, AppSync and DynamoDB, plus Lambda and API Gateway. The page does not say whether those count toward BCUs. Settle it in the Amplify console or with AWS support before B-004. If they do count, the sign-in and data path could pause during judging, which is risk R4 in the integration plan.

Action before step 1 of the deployment sequence: confirm with the hackathon rules and the Amplify console what "Amplify Free Tier" means for this stack, and record the answer in the decision log. Other Basic plan risks: content delivery pauses at the allowance, so the public URL would stop serving until the next month.

Action before step 1 of the deployment sequence: confirm with the hackathon rules and the Amplify console what "Amplify Free Tier" means for this stack, and record the answer in the decision log. Other Basic plan risks: content delivery pauses at the allowance, so the public URL would stop serving until the next month. Notifications arrive at 50, 80 and 100 percent.

## 3. Cost drivers and estimation method

| Service | Billing dimension | Expected MVP volume (assumption) | Unit price | Notes |
|---|---|---|---|---|
| Amplify Hosting and backend | Plan allowances (Basic: free) | Low traffic, judging period | $0 on Basic | See section 2. |
| EC2 instance | Instance hours, EBS volume, public IPv4 | One instance. Hours depend on stop and start discipline. | Verify | Largest fixed cost. Stop outside development, demo and judging. Instance size depends on OpenClaw sizing, a small general-purpose size is a starting assumption, not a measurement. |
| Public IPv4 address | Hourly while allocated | One | Verify | Billed as a public IPv4 address. |
| Bedrock | Input and output tokens per model | About 300 runs in testing and demo, about 100,000 input and 3,000 output tokens each (assumption) | Claude Haiku 5.5, EU profile: about $0.11 input and $0.55 output per million tokens (third-party, verify) | Proposed in C-002: about $0.012 per run, 3 to 4 USD for the project. `maxTokens` 1024. See [bedrock-model-and-knowledge-base](../04-agent/bedrock-model-and-knowledge-base.md) section 4. |
| Lambda | Requests, GB-seconds | Thousands of calls | Verify | Likely within the Lambda free allowance. Confirm. |
| API Gateway HTTP API | Per million requests | Thousands of calls | Verify | New-account free allowances are time limited. Do not assume. |
| AppSync | Operations and connection minutes | Low | Verify | |
| DynamoDB | On-demand read and write units, storage | Low | Verify | |
| Secrets Manager | $0.40 per secret per month plus API calls (per Secrets Manager pricing page) | One to three secrets | $0.40 per secret per month | Cache the secret inside the Lambda execution environment to limit API calls. |
| KMS | Per key per month plus requests | One HMAC key | Verify | Fallback: signing secret in Secrets Manager. |
| CloudWatch Logs | Ingestion and storage | Low with short retention | Verify | Avoid verbose logging. |
| S3 (optional) | Storage and requests | Small | Verify | |
| Data transfer | Out to the internet | Low | Verify | |

## 4. Cost controls

1. Create an AWS Budgets alert before deploying anything.
2. Stop the EC2 instance when not testing, demoing or being judged.
3. Short CloudWatch retention, no debug logging in `main`.
4. Cap Bedrock output tokens, use the smallest model that handles the three scenarios.
5. Reserved concurrency limit on the gateway Lambda to bound abuse cost.
6. No NAT Gateway, no WAF, no VPC endpoints, no Step Functions in the MVP.
7. Review the Billing console for each service after the first day.

## 5. Sources

| Source | URL | Status | Used for |
|---|---|---|---|
| Amplify pricing | https://aws.amazon.com/amplify/pricing/ | Read 2026-12-11 | Basic plan, BCUs, pause behavior, other services bill separately |
| Secrets Manager pricing | https://aws.amazon.com/secrets-manager/pricing/ | Read 2026-12-11 | $0.40 per secret per month, free-tier credits |
| AWS Free Tier | https://aws.amazon.com/free/ | Read 2026-12-11 | $200 credits, Free plan limits, services listed |
| AWS Pricing Calculator | https://calculator.aws/ | Not used yet | Unit prices for the rows marked Verify |
| Lambda, API Gateway, AppSync, DynamoDB, EC2, Bedrock, KMS, CloudWatch pricing pages | https://aws.amazon.com/{lambda,api-gateway,appsync,dynamodb,ec2,bedrock,kms,cloudwatch}/pricing/ | Not read | Unit prices, to verify |
| API Gateway and Lambda quotas | https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html | Not read | The 30 s HTTP API integration timeout, to verify |
| EC2 IMDS configuration | https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-service.html | Not read | IMDSv2 and hop limit settings, to verify |
| Amplify Gen 2 documentation | https://docs.amplify.aws/ | Not read | Custom resources, function access to Data, to verify |

Technical statements in this document set that rely on sources marked "Not read" come from general knowledge of the services and must be checked before the corresponding deployment step.

## 6. Decisions recorded for B-003 (2026-12-20)

| Item | Decision or status |
|---|---|
| Region | eu-central-1 (Frankfurt). Confirmed by the owner. Identity Center and the Bedrock models in C-002 are available there. Team A review still to be recorded. |
| Budget | Vantar-Hackathon, cost budget, monthly, 5 USD, whole account, created in the console (Budgets, Billing and Cost Management). Verified with the Vantar-Developer role on 2026-12-20. HealthStatus HEALTHY. |
| Budget alerts | Actual cost above 50%, 80% and 100%, plus forecast above 100%, sent to both members. Alert values at 5 USD: 2.50, 4, 5 and 5 USD. |
| Spend at check time | 0 USD actual (Cost Explorer, 2026-12-01 to 2026-12-21). The budget forecast showed 12.10 USD, which is AWS's forecast, not spend. Owner kept 5 USD knowing the forecast alert may fire early. |
| BCU question | Open. Question for AWS Support (Billing), sent or to be sent, case number to record: whether the 100 BCU-hour Basic allowance covers Cognito, AppSync and DynamoDB, or only Amplify compute and the PostgreSQL data API. Answer and case number to be recorded here when received. |

B-003 stays IN_PROGRESS until the BCU answer is recorded.
