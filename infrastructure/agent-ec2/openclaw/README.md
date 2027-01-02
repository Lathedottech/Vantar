# OpenClaw container for Claw-SD-01 (C-007)

## Pinned versions

| Item | Value |
|---|---|
| OpenClaw image | `ghcr.io/openclaw/openclaw:2026.12.15@sha256:53a39786e380ae9766459d790b593905bd39744edbb736e38de6da295df2f7d2` (C-001) |
| Bedrock provider plugin | `@openclaw/amazon-bedrock-provider@2026.12.15`, npm integrity `sha512-VMOPhFSQU4251iah6YiRlFTE43XSBCohzXj0B3VRJhbnAhi+CNvjQtmQUYd7mfI1T5oJRIlSSQL1rYWAozQN+g==` |
| Model (interim) | `eu.anthropic.claude-haiku-4-5-20251001-v1:0`, until AWS enables Haiku 5.5 for the account |
| Model (target, D-035) | `eu.anthropic.claude-haiku-5-5`. Switch by changing `agents.defaults.model.primary` |

The plugin is not bundled with OpenClaw. It is installed at build time with an exact version. Its transitive npm dependencies are resolved at build, so pin the built image by digest before deploying.

## What the image enforces

- The workspace (`AGENTS.md`, `skills/sd-support/SKILL.md`) and `openclaw.json` are root-owned and read-only, with `OPENCLAW_CONFIG_READONLY=1`.
- Tools: minimal profile, Vantar MCP tools only, `group:openclaw` denied, no tool search. Plugins: `amazon-bedrock` only. Memory, bundled skills, telemetry, OTel and update checks are off.
- Tokens: the entrypoint reads `openclaw_gateway_token` and `link_mcp_token` from Docker secret files into the process environment. The config refers to them as `${...}`. They are not in the image, the compose file or `docker inspect`.
- Bedrock credential (option B variant, [openclaw-architecture](../../../docs/04-agent/openclaw-architecture.md) section 5): the host assumes `vantar-agent-bedrock-role` every 20 minutes and writes 1-hour keys to `/opt/vantar/bedrock/credentials.json`. The SDK reads them through `credential_process` and re-reads them before expiry. IMDS is disabled in the SDK and unreachable from the container.

## Local test results (2026-12-31, Docker Desktop)

| Check | Result |
|---|---|
| `openclaw config validate` | Valid |
| Gateway starts with a read-only root, `cap_drop: ALL`, as uid 1000 | Yes, about 790 MB RSS |
| Model calls go through the egress proxy | 8 `TCP_TUNNEL` to `bedrock-runtime.eu-central-1.amazonaws.com` from 172.30.10.10 |
| SDK signs with the `credential_process` keys | Bedrock answered `UnrecognizedClientException` (fake keys rejected by AWS) |
| Tools offered to the model (fake model with the same config except the provider, `compose.local-c007-tools.yaml`) | Exactly the 8 `vantar__*` tools, no built-in tool |
| Chain run (fake Vantar, real vantar-link, real OpenClaw) | T-1 `ticket_get` then COMPLETE. T-2 wipe then PENDING_APPROVAL, sessions closed |

## Known items for review

- At startup, OpenClaw's plugin reconciliation (`[update-run]`) tries `registry.npmjs.org` once even with update checks off. The proxy refuses it (`TCP_DENIED`), and the pinned version is kept. It is harmless but shows in the deny log.
- Memory: about 0.8 GB for OpenClaw alone. `t3.small` (2 GB) is tight. Use `-c instanceType=t3.medium` if the host swaps.
- Not yet run: a real Bedrock answer. That needs the host deployed (needs approval), or real temporary keys locally.
