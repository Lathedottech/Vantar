# C-001 OpenClaw Feasibility Findings

Status: in progress. Local findings and proposed ADR are ready for review; Bedrock and resource sizing remain open. Run date: 2026-12-18.

Related: [OpenClaw architecture](openclaw-architecture.md), [MCP integration](mcp-integration.md), [proposed ADR-0009](../01-architecture/architecture-decisions/0009-openclaw-agent-runtime-and-mcp-transport.md), [Team C tasks](../06-team/team-c-tasks.md).

## Local test setup

- Image: `ghcr.io/openclaw/openclaw:2026.12.15`
- Digest: `sha256:53a39786e380ae9766459d790b593905bd39744edbb736e38de6da295df2f7d2`
- CLI output: `OpenClaw 2026.12.15 (5a832c2)`
- Image size reported by Docker: 2,888,285,057 bytes (about 2.69 GiB of image layers; not a RAM measurement).
- The dummy MCP server and OpenClaw ran on a Docker `--internal` network. A local fake OpenAI-compatible provider was used; no AWS, Microsoft, or Vantar credentials were supplied.
- Repro assets: [dummy MCP and mock model](../../tests/integration/mcp/c001-dummy-server.mjs), [OpenClaw config](../../tests/integration/mcp/c001-openclaw-config.json), [sandbox test config](../../tests/integration/mcp/c001-sandbox-config.json).

## Findings

| Question | Result | Evidence / follow-up |
|---|---|---|
| Version to pin | Candidate `2026.12.15` works from the recorded digest. | Verified by running the image's CLI offline. Keep the digest fixed while finishing this spike. |
| Streamable HTTP client fields | `url`, `transport: "streamable-http"`, `connectionTimeoutMs`, `requestTimeoutMs`, and static `headers` worked. | The server required a dummy header; `openclaw mcp probe` discovered both tools with no diagnostics. |
| Does MCP `isError` reach the model? | The tool error reaches the fake model as tool-result text, but not as an explicit `isError` field. | Dummy tool returned `isError: true`; the provider received `{"role":"tool","content":"dummy-isError-marker",...}` and the agent returned that text. OpenClaw's runtime marked the tool call as failed in its run metadata. |
| Can built-in tools be removed? | Yes, for the tested embedded OpenClaw run. | With `tools.profile: "minimal"`, `tools.alsoAllow: ["bundle-mcp"]`, `tools.toolSearch: false`, and `tools.deny: ["group:openclaw"]`, the fake provider received only `c001-dummy__error_probe` and `c001-dummy__ping`. Tool Search controls were present until `tools.toolSearch` was disabled. |
| Can a later run resume a session? | Yes, using the same `--session-id` and persistent state directory. | Two separate `openclaw agent --local` runs used the same explicit session id. The second provider request contained both the first and second user markers and the prior tool result. |
| Does the Docker sandbox work inside this image without a socket? | No; it fails closed before the agent run. | With sandbox mode `all`, provisioning failed because the image has no `docker` executable (`SandboxProvisioningError`, `ENOENT`). No Docker socket was mounted. OpenClaw's Docker backend uses the Docker CLI; a containerized Gateway needs access to its host daemon. Keep the outer container as the boundary; do not mount the socket. |
| Can the MCP server list change per run? | Not verified by experiment; the documented registry is configuration-scoped. | `mcp set` updates saved `mcp.servers` config; `mcp reload` only clears runtimes in the current process. **Blocked pending A's confirmation** that one configured `vantar-link` server is sufficient; per-run mutation is out of scope unless A requires it. |
| Can Bedrock API keys be scoped to a model? | IAM policies can restrict model invocation resources. | AWS documents that short-term keys inherit the generating IAM principal's permissions and long-term keys use an IAM user's attached policies. Long-term keys are for exploration; short-term keys expire within 12 hours and are region-specific. See [API keys](https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html) and [IAM policy examples](https://docs.aws.amazon.com/bedrock/latest/userguide/security_iam_id-based-policy-examples.html). |

## Blocked / pending input

- **Bedrock token lifecycle:** OpenClaw short-term token acquisition/refresh and secure delivery are unverified. Requires the C-002/B-003 model and credential choices plus an approved test environment; no AWS credentials or account-side test were used.
- **Bedrock scope and capacity:** exact inference-profile/model ARNs and region, then CPU/RAM sizing, require C-002/B-003 decisions and a controlled run with the selected model. The fake provider is not representative, and the 2.69 GiB image-layer size is not a memory estimate.
- **Contract approval:** A must review [proposed ADR-0009](../01-architecture/architecture-decisions/0009-openclaw-agent-runtime-and-mcp-transport.md) and confirm whether per-run MCP server mutation is required.

C-001 remains in progress until the blocked inputs are resolved or accepted as follow-up work and A approves or amends the MCP contract.
