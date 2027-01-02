# Agent host: EC2, Docker isolation and egress proxy (C-004)

One EC2 instance that runs the agent runtime in three containers ([openclaw-architecture](../../docs/04-agent/openclaw-architecture.md) section 3, [deployment-architecture](../../docs/02-aws/deployment-architecture.md) section 2). **Deploying needs the owner's go-ahead** (`needs-approval`). Changes to `egress/` need Team A review.

```
EC2 (IMDSv2 required, hop limit 1, no inbound, SSM only)
├── agent_internal  (internal: true, no default route)
│   ├── openclaw     172.30.10.10   → proxy → bedrock-runtime.eu-central-1.amazonaws.com only
│   ├── vantar-link  172.30.10.11   → proxy → the Vantar gateway host only
│   └── egress-proxy 172.30.10.2
└── egress          egress-proxy only, the one container with a route out
```

## Controls

| Control | Where | Test |
|---|---|---|
| IMDSv2 required, hop limit 1, metadata tags off | `lib/agent-ec2-stack.ts` | `test/stack.test.ts` |
| Containers dropped at `DOCKER-USER` for `169.254.169.254` (second layer) | user data, `vantar-imds-block.service` | `test/stack.test.ts`, `scripts/verify-isolation.sh` |
| No inbound rule, egress TCP 443 only, no key pair, SSM Session Manager | stack | `test/stack.test.ts` |
| Instance role: SSM core, own log group, Bedrock invoke on named models. Explicit deny on Secrets Manager, KMS, Lambda, API Gateway, DynamoDB, S3, IAM | stack | `test/stack.test.ts` |
| Bedrock: the EU Haiku 5.5 profile, plus the model in its six EU regions only through that profile (C-002) | `lib/config.ts`, stack | `test/stack.test.ts` |
| OpenClaw and vantar-link on an internal network; only the proxy has a route out | `compose/compose.yaml` | `test/compose-egress.test.ts`, `verify-isolation.sh` |
| Proxy: CONNECT to port 443 only, exact host names per source container, private and metadata ranges refused, denies logged as `TCP_DENIED` | `egress/squid.conf`, `egress/*.allowlist` | `test/compose-egress.test.ts`, `verify-isolation.sh` |
| No Docker socket, no host network, no privileges, no published port, `cap_drop: ALL`, read-only root, `no-new-privileges` | compose | `test/compose-egress.test.ts`, `verify-isolation.sh` |
| Tokens as Docker secrets (files, mode 0400), never environment values | compose | `test/compose-egress.test.ts` |
| Container logs to CloudWatch `/vantar/agent-ec2` (14 days) through the `awslogs` driver | user data | manual |

Residual risk, unchanged from the design: after a container escape, the host itself has HTTPS egress. It holds no Microsoft credential and its role cannot read secrets.

## Model access

- The role allows Haiku 5.5 through `eu.anthropic.claude-haiku-5-5`. While AWS has not enabled Haiku 5.5 for the account, synth with `-c interimModel=haiku-4-5` to add the Haiku 4.5 EU profile for testing. Remove it once Haiku 5.5 works.
- With hop limit 1 the containers cannot use the instance role. How OpenClaw gets its Bedrock credential is C-007 (openclaw-architecture section 5). Instance-role option A would need hop limit 2 and is not compatible with this stack.
- The proxy settings `HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1` work for vantar-link (Node 24 `fetch`). C-007 must verify that OpenClaw's Bedrock client honors them.

## Synth and test (no AWS access needed)

```sh
npm test                                   # includes test/*.test.ts
npm run typecheck
cd infrastructure/agent-ec2 && npx aws-cdk@2 synth -c account=<ACCOUNT_ID>
```

## Local isolation test (Docker Desktop)

`compose/compose.local-test.yaml` replaces openclaw and vantar-link with idle Node containers, so the network checks can run without tokens or OpenClaw:

```sh
cd infrastructure/agent-ec2/compose
OPENCLAW_IMAGE=node:24-alpine VANTAR_URL=https://checkip.amazonaws.com VANTAR_AGENT_ID=FAKE-agent \
GATEWAY_ALLOWLIST=./local-test/gateway.allowlist \
docker compose -f compose.yaml -f compose.local-test.yaml up -d --build
sh ../scripts/verify-isolation.sh
docker compose -f compose.yaml -f compose.local-test.yaml down
```

## Before deploy

1. Owner's go-ahead, and Team A approval of this PR.
2. Pin the base images by digest (`alpine:3.22` in `egress/Dockerfile`, `node:24-alpine` in `apps/agent-host/Dockerfile`).
3. C-007 has produced the OpenClaw image and chosen the Bedrock credential option.

## Deploy (after approval)

1. `npx aws-cdk@2 deploy -c account=<ACCOUNT_ID>` with the Identity Center admin role. Note the `SessionCommand` output.
2. Open a session with `aws ssm start-session --target <instance-id>`. Then put the repository's `infrastructure/agent-ec2` and `apps/agent-host` folders on the host under `/opt/vantar/src`.
3. Write the deploy-time files:
   - `/opt/vantar/gateway.allowlist`: the exact gateway host, for example `abcde12345.execute-api.eu-central-1.amazonaws.com`.
   - `/opt/vantar/agent.env`: `VANTAR_URL`, `VANTAR_AGENT_ID`, `OPENCLAW_IMAGE`.
   - `/opt/vantar/secrets/{vantar_agent_token,openclaw_gateway_token,link_mcp_token}`: mode 0400, root owned, pasted in the session. Never committed, never sent in chat.
4. `cd /opt/vantar/src/infrastructure/agent-ec2/compose && docker compose --env-file /opt/vantar/agent.env up -d --build`
5. `sh ../scripts/verify-isolation.sh`. Every line must be PASS. Keep the output for A-022.
6. Stop the instance when it is not in use (`aws ec2 stop-instances`). A t3.small costs about 0.024 USD per hour in Frankfurt while running (about 17 USD for a full month), plus about 1.60 USD per month for the 20 GB volume. The public IPv4 address costs about 0.005 USD per hour while the instance runs.
