# ADR-0009: OpenClaw agent runtime and MCP transport

Status: Proposed (C-001). Awaiting review and acceptance by Team A.

## Context

Vantar needs a real OpenClaw agent that reaches the gateway only through `vantar-link`. The agent is an untrusted component: it must have no Microsoft credential or direct route to Microsoft, and no Vantar session token. OpenClaw's tool exposure and sandbox behavior must be validated on the exact image before deployment.

C-001 tested candidate image `ghcr.io/openclaw/openclaw:2026.12.15`, digest `sha256:53a39786e380ae9766459d790b593905bd39744edbb736e38de6da295df2f7d2`, using a local dummy MCP server and a fake model on an internal Docker network. No AWS, Microsoft, or Vantar credentials were used. Full observations are in [C-001 feasibility findings](../../04-agent/openclaw-feasibility-findings.md).

## Decision

Propose the following for A's approval:

1. Pin OpenClaw to `2026.12.15` by image digest. Do not deploy a mutable tag.
2. Configure one Streamable HTTP MCP server pointing to `vantar-link`. Keep the Vantar agent and session tokens outside the OpenClaw container; `vantar-link` attaches the session token when forwarding a request. Static HTTP headers are supported, but this design does not put a session credential in OpenClaw config.
3. Use a minimal tool profile and expose only the configured MCP server:

   ```json5
   {
     tools: {
       profile: "minimal",
       alsoAllow: ["bundle-mcp"],
       toolSearch: false,
       deny: ["group:openclaw"],
     },
   }
   ```

   On the tested image, this presented only the configured MCP tools to the model. `toolSearch: false` is required to remove the `tool_search`, `tool_describe`, and `dispatch_action` control tools.
4. Do not enable OpenClaw's Docker sandbox inside the agent container. On the tested image, sandbox mode `all` failed closed because the Docker CLI was absent. The Docker backend also needs host-daemon access when OpenClaw runs in a container. Do not mount the Docker socket; the outer EC2/Docker isolation is the sandbox boundary.
5. Reuse the same persisted OpenClaw session id when `vantar-link` resumes a ticket after approval. The local test confirmed that a later `openclaw agent --local` run with the same id and state directory sees the earlier turn.
6. Treat MCP `isError` as runtime failure state, not as a separate boolean delivered to the model. The local provider received the tool-result content and OpenClaw retained failure metadata. Keep the agent-facing result text explicit and coarse; do not rely on the model seeing an `isError` field.

## Consequences

- The OpenClaw image is pinned and its Vantar tool surface is explicit, but the real `vantar-link` and gateway connection still require integration tests.
- Docker socket access is not introduced. The outer container and host network policy must provide isolation; A should verify the controls against the security acceptance criteria.
- Session resumption requires persistent OpenClaw state for the lifetime of a ticket. The state directory must not be shared across unrelated trust domains.
- AWS IAM can restrict Bedrock inference to model resources, but the selected model, region, inference-profile ARNs, short-term token refresh path, output limits, and production CPU/RAM sizing remain open pending B-003/C-002 and A's review. AWS documents long-term Bedrock API keys for exploration, not production. The local mock provider does not answer runtime credential or capacity questions.
- The local findings do not establish that MCP server definitions can be mutated per run. The proposed design uses one configured `vantar-link` server; A should confirm that is sufficient.

## Rejected options

- **Mount the host Docker socket into OpenClaw:** rejected because it grants the agent container control of the host Docker daemon.
- **Use the `coding` profile or leave Tool Search at its default:** rejected for the agent, because the model then receives additional built-in tools or Tool Search controls.
- **Use a mutable image tag:** rejected because it does not make the tested runtime reproducible.

## Related

[OpenClaw architecture](../../04-agent/openclaw-architecture.md), [MCP integration](../../04-agent/mcp-integration.md), [C-001 findings](../../04-agent/openclaw-feasibility-findings.md), [agent harness design](../../04-agent/agent-harness-design.md).
