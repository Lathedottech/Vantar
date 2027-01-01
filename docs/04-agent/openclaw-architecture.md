# OpenClaw Architecture for Claw-SD-01

Status: draft v0.2. Candidate OpenClaw image tested locally; not deployed to EC2. Proposed integration decisions await Team A review. Related: [harness design](agent-harness-design.md), [MCP integration](mcp-integration.md), [C-001 feasibility findings](openclaw-feasibility-findings.md), [proposed ADR-0009](../01-architecture/architecture-decisions/0009-openclaw-agent-runtime-and-mcp-transport.md), [AWS deployment](../02-aws/deployment-architecture.md), [trust boundaries](../01-architecture/trust-boundaries.md).

## 1. Role

OpenClaw is the agent runtime for `Claw-SD-01`. It is independent of Vantar and untrusted (zone Z0). Vantar does not replace or modify it. Vantar controls what the agent can reach and what its requests can do.

## 2. What was verified, and what was not

Verified in the OpenClaw documentation (docs.openclaw.ai, read 2026-12-11):

| Fact | Source page |
|---|---|
| OpenClaw is an open-source, self-hosted Gateway that connects chat channels to AI agents. It has a telemetry version check that can be turned off. | Home |
| The agent workspace defaults to `~/.openclaw/workspace`. `AGENTS.md` there is loaded at the start of every session. Config and credentials live outside it, under `~/.openclaw/`. | Agent workspace |
| The workspace is the default working directory, not a hard sandbox. Isolation needs `agents.defaults.sandbox`. | Agent workspace |
| Bootstrap files are truncated when injected (defaults: 20,000 characters per file, 60,000 total). | Agent workspace |
| The `## Tools` section of `AGENTS.md` is guidance only. It does not control which tools exist. | Agent workspace |
| A skill is `<workspace>/skills/<name>/SKILL.md` with YAML frontmatter (`name`, `description`) and a markdown body. Workspace skills have the highest precedence. `openclaw skills list` shows loaded skills. | Skills, Creating skills |
| `openclaw agent --message "..."` runs the agent with a message. | Creating skills |
| Tool availability is controlled by `tools.allow`, `tools.deny`, profiles and groups. Group denies override explicit allows. | Tool policy |
| MCP servers are defined under `mcp.servers`. Their tools are exposed as plugin tools (`bundle-mcp`), named with a server prefix such as `outlook__send_mail`. In sandboxed sessions they also need an entry in `tools.sandbox.tools`. | Tool policy, MCP CLI |
| OpenClaw acts as an MCP client with stdio, SSE/HTTP and Streamable HTTP transports. `openclaw mcp` has `add`, `set`, `status`, `probe`, `doctor`, `reload`. | MCP CLI, Transports |
| Every tool result, including MCP results, is size-limited before the model sees it. | Tools |
| Amazon Bedrock is supported through the Converse provider (`amazon-bedrock`, `auth: "aws-sdk"`). Auth uses the AWS SDK default credential chain: environment, shared config or instance role. An optional `AWS_BEARER_TOKEN_BEDROCK` is supported. Region defaults to `us-east-1`. | Amazon Bedrock |

Verified locally on the candidate OpenClaw `2026.12.15` image in C-001:
- The pinned candidate digest, Streamable HTTP URL/transport, request and connection timeouts, static headers, tool discovery, and a mediated tool call.
- `tools.profile: "minimal"`, `tools.alsoAllow: ["bundle-mcp"]`, `tools.toolSearch: false`, and `tools.deny: ["group:openclaw"]` exposed only the configured MCP tools in the test run.
- The MCP `isError` content reaches the model, but the error flag is not present as a separate field in the OpenAI-compatible tool-result message.
- A second `openclaw agent --local` run resumes context when it uses the same session id and persistent state directory.
- Docker sandbox mode fails closed inside the pinned container because the Docker CLI is absent. The Docker backend requires the CLI and, when OpenClaw itself runs in Docker, access to the host daemon. The Docker socket remains prohibited; the outer container is the isolation boundary.

Still open or blocked in C-001:
- Whether saved MCP server definitions must change per run. Documented `mcp set` changes saved config; `mcp reload` only affects the current process. A must confirm whether the one-configured-server contract is sufficient.
- Whether OpenClaw can obtain and refresh a short-term Bedrock token safely, and which model/inference-profile ARN and region to scope. AWS documents IAM resource scoping, but no credentials or AWS calls were used.
- Runtime CPU/RAM requirements with the selected Bedrock model. The local mock provider is not representative; see [C-001 findings](openclaw-feasibility-findings.md).

## 3. Runtime topology on the agent host

Three containers on one EC2 instance. This refines the single-proxy sketch in [deployment-architecture](../02-aws/deployment-architecture.md) section 1: the Vantar gateway is reached only through `vantar-link`.

```mermaid
flowchart LR
    subgraph HOST[EC2 host: IMDSv2 required, hop limit 1, no inbound]
        subgraph INT[Docker network agent_internal: internal, no default route]
            OC[openclaw<br/>Gateway bound to localhost<br/>workspace: AGENTS.md, skills/sd-support]
            VL[vantar-link<br/>orchestrator + MCP forwarder<br/>holds agent token]
        end
        subgraph EGR[Docker network egress]
            PX[egress-proxy<br/>allowlist: Bedrock runtime host]
        end
        OC -- "MCP, no credentials" --> VL
        OC -- "model calls" --> PX
        VL --- EGR
    end
    VL -->|"HTTPS: session token"| GW[Vantar /mcp and /agent/sessions]
    PX --> BR[Amazon Bedrock]
    OC -. "no route" .-x MS[Microsoft Graph / Entra / Intune]
```

| Container | Responsibility | Holds | Does not |
|---|---|---|---|
| `openclaw` | Runs `Claw-SD-01`: model loop, MCP client, workspace files | A Bedrock credential only (see section 5). No Vantar token. No Microsoft credential. | Reach the internet directly. Run shell or file tools. |
| `vantar-link` | Gets a task from Vantar, creates a task-bound session, starts the OpenClaw run, forwards MCP traffic with the session token, returns the final report | The long-lived agent token (Docker secret) | Interpret or alter MCP content. Make authority decisions. |
| `egress-proxy` | Allows OpenClaw's model traffic to the Bedrock runtime host only | Nothing | Allow any other destination. |

Because OpenClaw reaches Vantar only through `vantar-link`, the model never sees any Vantar credential, cannot choose its ticket, and cannot call another Vantar route.

**[proposal, C-006, needs A review]** `vantar-link` starts runs through the OpenClaw Gateway's OpenAI-compatible endpoint (`POST /v1/chat/completions`, session key header per ticket). That requires the Gateway to listen on `agent_internal` (`gateway.bind: "lan"`, token auth) instead of localhost, and `vantar-link` to hold the OpenClaw Gateway token as a second Docker secret. That token is an operator credential for OpenClaw, not a Vantar credential. No port is published. Verified with `2026.12.15` on 2026-12-20; details in [apps/agent-host](../../apps/agent-host/README.md).

## 4. Workspace and configuration layout

Deployed by C from this repository. Nothing here contains a secret.

| Repository path | Deployed to | Note |
|---|---|---|
| `agent/sd-support/AGENTS.md` | `<workspace>/AGENTS.md` | Kept well under the 20,000-character injection limit |
| `agent/sd-support/SKILL.md` | `<workspace>/skills/sd-support/SKILL.md` | Directory name equals the frontmatter `name` |
| `agent/sd-support/config/` | `~/.openclaw/openclaw.json` (rendered at deploy) | Tool policy, MCP server, Bedrock provider. Illustrative sketch in [mcp-integration](mcp-integration.md) section 8. |
| `agent/sd-support/examples/` | Not deployed | Scenario prompts and expected report examples |

Other workspace files that OpenClaw can create or read (`SOUL.md`, `USER.md`, `MEMORY.md`, `memory/`, `BOOTSTRAP.md`) are not used. Delete `BOOTSTRAP.md` after setup. Memory features stay off so ticket data is not persisted (see [harness design](agent-harness-design.md) section 4).

## 5. Model access

- Provider: Amazon Bedrock through OpenClaw's `amazon-bedrock` provider. Proposed in C-002: Claude Haiku 5.5 through the EU geo inference profile (`eu.` model ID) from `eu-central-1`, `maxTokens` 1024. See [bedrock-model-and-knowledge-base](bedrock-model-and-knowledge-base.md), which also has the IAM statement for whichever option below is chosen.
- Because the provider uses the AWS SDK credential chain, the credential question from the AWS design is answered by the options OpenClaw supports:

| Option | How | Trade-off |
|---|---|---|
| A. Instance role | Instance profile with `bedrock:InvokeModel*` on named models. Needs IMDS hop limit 2, which lets any container reach the role. | Simple. The role has only Bedrock invoke, so a leak costs model usage. Weakens the metadata isolation. |
| B. Bedrock API key | A short-term bearer token as a Docker secret, refreshed before expiry. AWS says it inherits the generating IAM principal's permissions and is region-specific. | Avoids IMDS access, but OpenClaw token refresh and secure token delivery are unverified. Long-term Bedrock keys use an IAM user and are documented for exploration only. |
| C. Host model proxy | A proxy on the host signs requests with the instance role. Needs a base URL override that OpenClaw honors for Bedrock. | Strongest. Most parts to build. |

AWS documents model-scoped IAM permissions for Bedrock inference, but a production credential option is not chosen. First verify OpenClaw can obtain and refresh a short-term key safely; otherwise compare the instance-role and host-proxy options with A. Do not use a long-term Bedrock API key for production. Decision owner: C, with A reviewing (C-001, C-007).

## 6. Trust and exposure

- The OpenClaw Gateway listens on localhost inside its container. No port is published. The host has no inbound rules, so its control UI and channels are unreachable from outside.
- No messaging channels are configured. Tasks enter only through `vantar-link`.
- ClawHub, community skills and plugins are not installed. Only `sd-support` is allowed. Updates are applied from a pinned, reviewed image.
- The telemetry version check is turned off.
- Anything OpenClaw produces is untrusted. Vantar treats an MCP call from it like any other input from zone Z0.

## 7. Version and update policy

OpenClaw `2026.12.15` is the C-001 candidate, pinned by digest in [the findings](openclaw-feasibility-findings.md); ADR-0009 is proposed, not accepted. Change the version only through a reviewed pull request followed by the agent integration tests. Recheck version-dependent behavior when upgrading.
