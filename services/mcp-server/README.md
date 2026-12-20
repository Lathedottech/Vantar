# mcp-server

MCP protocol surface for Claw-SD-01 (task C-029). Owner: C. Streamable HTTP, JSON responses only, stateless. It holds **no authorization logic**: it checks protocol shape and the approved argument schema (C-014), then hands the call to Team A's pipeline (A-019) and relays the result.

## Files

| Path | Content |
|---|---|
| `src/handler.ts` | `createMcpHandler(options)`: transport-agnostic `HttpRequest -> HttpResponse`, so the same code runs in `node:http` and in the gateway hosting (B-010) |
| `src/result.ts` | Strict `VantarToolResult` check (contract fields and state rules) and the fail-closed result |
| `src/types.ts` | `GatewayPipeline` and `SessionVerifier`: the interfaces A-019 and A-013 implement |
| `src/node-server.ts` | Local `node:http` transport with a streaming body limit |
| `scripts/dev-server.ts`, `scripts/config.ts` | Local server with a **stub** pipeline that authorizes nothing, and its environment config. Development only |

## Run

Node 24 or later, no dependencies:

    node --test services/mcp-server/test/
    MCP_DEV_TOKEN=vst_<43 chars> node services/mcp-server/scripts/dev-server.ts 8787

## Behavior

| Input | Result | Pipeline called |
|---|---|---|
| Path other than `/mcp` | 404 | No |
| `GET`, `DELETE` (no SSE stream, no MCP session) | 405, `Allow: POST` | No |
| Any `Origin` header (browser, DNS rebinding) | 403 | No |
| No `Authorization: Bearer vst_...`, or session not valid (`SessionVerifier`) | 401, empty body | No |
| Content type not `application/json` | 415 | No |
| Body over 64 KiB | 413 | No |
| Unsupported `MCP-Protocol-Version` header | 400 | No |
| Invalid JSON | 400, JSON-RPC `-32700` | No |
| Batch, wrong `jsonrpc`, bad id or params | 400, JSON-RPC `-32600` | No |
| Notification or client response | 202, no body | No |
| `initialize` | Negotiated version (`2025-11-25`, `2025-06-18`, `2025-03-26`), `tools.listChanged: false`, no `instructions` | No |
| `tools/list` | Exactly the approved definitions from `packages/tool-registry` | No |
| `tools/call`, unknown tool or extra params | JSON-RPC `-32602` | No |
| `tools/call`, arguments fail the approved schema | `FAILED` / `INVALID_ARGUMENTS`, `isError: true` | No |
| `tools/call`, valid | Pipeline result as `structuredContent` and as JSON text | Yes |
| Pipeline throws, returns a non-contract result, another `requestId`, or more than 256 KiB | `FAILED` / `INTERNAL`, `isError: true` | Yes |

`isError` is `true` for `BLOCKED`, `QUARANTINED`, `FAILED` and `RETRY_LATER`. `PENDING_APPROVAL` is returned immediately and is not an error. A result with any field outside the contract (an exact policy reason, a Microsoft error body) or a reason code outside the coarse set is replaced by `FAILED` / `INTERNAL`.

The MCP layer generates `requestId` and sends the registry's `definitionHash` of the served tool as `presentedDefinitionHash`.

## OpenClaw interoperability (2026-12-20)

Checked with the pinned `ghcr.io/openclaw/openclaw:2026.12.15` on a Docker `--internal` network, with `scripts/dev-server.ts` and the fake model in [tests/integration/mcp/c029-fake-model.mjs](../../tests/integration/mcp/c029-fake-model.mjs). Config: [c029-openclaw-config.json](../../tests/integration/mcp/c029-openclaw-config.json). No real credentials (the session token is a fixture value the stub accepts).

- `openclaw mcp probe`: `vantar: 8 tools`.
- `openclaw agent --local`: the model was offered exactly the 8 `vantar__*` tools. Its `vantar__kb_search` call reached the server as `kb_search@1`, and the result reached the model.
- OpenClaw passes the model the `structuredContent` (prefixed `structuredContent:`), not the `content` text. Both carry the same `VantarToolResult`.

Repro (Git Bash, from the repository root; `TOKEN` is the value in the config):

    docker network create --internal c029-net
    docker run -d --name c029-mcp --network c029-net -v "$PWD:/repo:ro" -e MCP_DEV_TOKEN=$TOKEN --entrypoint node ghcr.io/openclaw/openclaw:2026.12.15 /repo/services/mcp-server/scripts/dev-server.ts 3333 0.0.0.0
    docker run -d --name c029-model --network c029-net -v "$PWD/tests/integration/mcp:/t:ro" --entrypoint node ghcr.io/openclaw/openclaw:2026.12.15 /t/c029-fake-model.mjs
    docker run --rm --network c029-net -v "$PWD/tests/integration/mcp/c029-openclaw-config.json:/cfg/openclaw.json:ro" -e OPENCLAW_CONFIG_PATH=/cfg/openclaw.json -e OPENCLAW_STATE_DIR=/tmp/state ghcr.io/openclaw/openclaw:2026.12.15 openclaw agent --local --session-id c029 -m check
    docker logs c029-model

## Open points for Team A

1. **Pipeline interface.** `GatewayPipeline.handleToolCall(ToolCallRequest)` and `SessionVerifier.isValid(token)` in `src/types.ts` are proposals for A-019 and A-013.
2. **`decisionId` without a decision.** Results this layer produces itself (`INVALID_ARGUMENTS`, `INTERNAL`) use `decisionId: "dec-none"`, because the contract requires the field. A may prefer making it optional.
3. **Audit of pre-pipeline rejections.** Unknown tools and invalid arguments are rejected here with no pipeline call, so they are not in the audit chain. A decides whether they need an audit event (SEC-05 accepts either outcome).
4. **Integrity check at `tools/list`.** mcp-integration section 6 says the gateway checks the served manifest at `tools/list`. This layer serves the registry and does not call the pipeline for `tools/list`. A hook can be added when A-037 defines the check.
