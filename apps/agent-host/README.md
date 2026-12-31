# agent-host: vantar-link

Host component of the agent runtime (task C-006). Owner: C. It sits between OpenClaw and Vantar:

- holds the long-lived **agent token** (Docker secret) and uses it only on `/agent/sessions` routes;
- creates a ticket-bound session and starts an OpenClaw run with **only the ticket ID**;
- forwards OpenClaw's MCP traffic to Vantar `/mcp`, attaching the session token and relaying bodies **byte for byte**;
- enforces a maximum run duration and a tool-call budget, posts the final report and closes the session;
- resumes a ticket that is waiting for approval with the same Vantar session and OpenClaw session.

It makes no authority decision. OpenClaw never receives a Vantar token.

## Files

| Path | Content |
|---|---|
| `src/main.ts` | Entry point: forwarder listener and the orchestrator loop |
| `src/config.ts` | Configuration. The only module that reads the environment (FP-04). Secrets only from files |
| `src/vantar-client.ts` | `POST /agent/sessions`, `/agent/sessions/{id}/close`, `/agent/reports` |
| `src/forwarder.ts`, `src/http.ts` | MCP forwarder on `:8790/mcp` for OpenClaw |
| `src/active-run.ts` | The one active run: abort signal, tool-call count, approvals seen pending |
| `src/launcher.ts` | `RunLauncher` and `OpenClawChatLauncher` (OpenClaw Gateway `POST /v1/chat/completions`) |
| `src/orchestrator.ts` | Session, run, limits, report, close, resume |
| `src/report.ts` | Report status from the `Status:` line of the SKILL.md report format |
| `Dockerfile`, `.dockerignore` | Image with `src/` only, non-root |

## Run

Node 24 or later, no dependencies:

    node --test apps/agent-host/test/

Configuration (environment, no secrets):

| Variable | Default | Meaning |
|---|---|---|
| `VANTAR_URL` | required | Gateway base URL. `https` only, unless `VANTAR_ALLOW_HTTP=true` (local tests) |
| `VANTAR_AGENT_ID` | required | For example `claw-sd-01` |
| `VANTAR_AGENT_TOKEN_FILE` | `/run/secrets/vantar_agent_token` | Docker secret with the agent token |
| `OPENCLAW_URL` | `http://openclaw:18789` | OpenClaw Gateway on the internal network |
| `OPENCLAW_GATEWAY_TOKEN_FILE` | `/run/secrets/openclaw_gateway_token` | Docker secret with the OpenClaw Gateway token |
| `OPENCLAW_AGENT` | `openclaw/default` | OpenAI-compatible agent target |
| `LINK_MCP_TOKEN_FILE` | `/run/secrets/link_mcp_token` | Docker secret with the link caller token OpenClaw must send to the forwarder (32 to 256 printable characters, distinct from the other tokens) |
| `LINK_LISTEN_HOST`, `LINK_LISTEN_PORT` | `127.0.0.1`, `8790` | Forwarder listener. Loopback by default. In Docker, set it to the container's address on the internal network only, never a published interface |
| `LINK_MAX_RUN_SECONDS` | `300` | Maximum run duration (10 to 3600) |
| `LINK_MAX_TOOL_CALLS` | `25` | Tool-call budget per run (1 to 200) |
| `LINK_POLL_SECONDS` | `15` | Wait between session requests when there is no work |
| `LINK_RESUME_SECONDS` | `60` | Delay before a pending-approval ticket is resumed |

Setting `VANTAR_AGENT_TOKEN`, `OPENCLAW_GATEWAY_TOKEN` or `LINK_MCP_TOKEN` in the environment is refused at startup. A missing or malformed secret file stops startup.

Docker secrets (sketch for C-004):

```yaml
services:
  vantar-link:
    build: ./apps/agent-host
    read_only: true
    networks: [agent_internal, egress]
    secrets: [vantar_agent_token, openclaw_gateway_token, link_mcp_token]
secrets:
  vantar_agent_token: { file: /etc/vantar/vantar_agent_token }      # on the host, never in the repository
  openclaw_gateway_token: { file: /etc/vantar/openclaw_gateway_token }
  link_mcp_token: { file: /etc/vantar/link_mcp_token }              # also used by OpenClaw, see below
```

**Link caller token.** The forwarder accepts a request only with `Authorization: Bearer <link token>`, compared in constant time, so a peer that merely reaches port 8790 cannot borrow the active session. OpenClaw sends it as a static header on its MCP server entry (`mcp.servers.vantar.headers`, verified in C-001). It only opens the forwarder: it is not a Vantar credential, it is dropped before forwarding and the session token is attached instead. Generate it per deployment (for example `openssl rand -base64 48`) and keep it outside the repository, like the other secrets.

## Behavior

| Situation | vantar-link does |
|---|---|
| No assigned ticket (`204`) | Waits `LINK_POLL_SECONDS` |
| Run message | `Ticket <id>.` or `Resume ticket <id>.`, nothing else. OpenClaw session key `vantar-ticket-<id>` |
| MCP request from OpenClaw | Drops its headers except `content-type`, `accept`, `mcp-protocol-version`, `mcp-session-id`; adds `Authorization: Bearer <session token>`; relays the body and the response unchanged |
| MCP request without the link caller token | `401`, nothing sent to Vantar, no budget used |
| Batch (JSON array) or a body that is not one JSON object | `400` JSON-RPC `-32600`, nothing sent to Vantar, no budget used |
| MCP request with no active run, or after the run stopped | `503`, nothing sent to Vantar |
| Tool call over the budget | JSON-RPC error `-32000` to OpenClaw, nothing sent to Vantar, run aborted. Report `ESCALATE`, close `ESCALATED` |
| Run longer than the limit (capped at session expiry) | Run aborted. Report `ESCALATE`, close `TIMEOUT` |
| OpenClaw run fails | Report `ESCALATE`, close `ESCALATED` |
| Run ends | Report status from the agent's `Status:` line, checked against what the run saw: `PENDING_APPROVAL` needs an approval this run saw still pending; `COMPLETE` with an approval still pending becomes `PENDING_APPROVAL`; no status line becomes `ESCALATE` |
| `PENDING_APPROVAL` | Session closed with `PENDING_APPROVAL` (stays valid), ticket resumed after `LINK_RESUME_SECONDS` with the same session token and OpenClaw session key. Dropped if the session expires first |

Report text is the agent's own text, truncated to 20,000 characters, never edited. Logs carry ids, counts and statuses only.

## Integration check with OpenClaw (2026-12-20)

Four containers on a Docker `--internal` network, no real credentials: the fake Vantar in [tests/integration/agent-host/c006-fake-vantar.ts](../../tests/integration/agent-host/c006-fake-vantar.ts) (real A-013 session service, real C-029 MCP handler, scripted pipeline), the fake model [c006-fake-model.mjs](../../tests/integration/agent-host/c006-fake-model.mjs), OpenClaw `2026.12.15` as Gateway with [c006-openclaw-config.json](../../tests/integration/agent-host/c006-openclaw-config.json), and vantar-link with its three secrets mounted as read-only secret files. Before a run, replace `REPLACE_WITH_LINK_MCP_TOKEN` in the OpenClaw config with the value of the `link_mcp_token` secret.

- T-1: session, run (`Ticket T-1.`), `ticket_get` through the forwarder, report `COMPLETE`, close `COMPLETE`.
- T-2: `intune_device_wipe` returned `PENDING_APPROVAL`; session closed `PENDING_APPROVAL`; 8 seconds later resumed (`Resume ticket T-2.`) with the same session; `approval_status` returned `COMPLETED`; report `COMPLETE`, close `COMPLETE`.
- The model was offered exactly the 8 `vantar__*` tools and received only the run messages above (OpenClaw prefixes a timestamp).
- No `vat_` or `vst_` token in the OpenClaw container's environment, config, state files or `/run/secrets`.
- Two requests with the same `x-openclaw-session-key` share history: the second run started with 8 messages instead of 3.
- Memory after the runs: OpenClaw Gateway about 1.14 GiB, vantar-link about 52 MiB.

Image check: `docker build apps/agent-host` holds only `/app/src/*.ts`, runs as `node`, contains no token pattern, and refuses to start with a token in the environment or without the secret file.

## Open points

1. **OpenClaw Gateway exposure (for A).** Starting runs from another container needs the OpenClaw Gateway on the internal Docker network (`gateway.bind: "lan"`, token auth, `gateway.http.endpoints.chatCompletions.enabled`), not on localhost as [openclaw-architecture](../../docs/04-agent/openclaw-architecture.md) section 3 says. OpenClaw documents this token as a full operator credential for OpenClaw. vantar-link holds it as a second Docker secret; it is not a Vantar credential. The network stays internal with no published port.
2. **Resume mechanism (D-058).** Implemented as a timer. A ticket-event trigger can replace it later.
3. **A-013 session lifetime.** A session closed with `PENDING_APPROVAL` stays valid until it expires (15 minutes by default), and an expired pending session is never picked again by `createSession`. An approval slower than the session lifetime leaves the ticket stuck.
4. **Report status.** The agent's status is a claim. vantar-link checks it only against the approvals it saw; the audit trail remains the source of truth (C-020).
