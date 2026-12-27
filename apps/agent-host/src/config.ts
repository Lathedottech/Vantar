import { readFileSync } from "node:fs";

/**
 * vantar-link configuration (C-006). The only module that reads the environment (FP-04).
 * Secrets come from files (Docker secrets), never from environment variables, so they do not
 * appear in `docker inspect`, image layers or child-process environments.
 */
export interface LinkConfig {
  /** Vantar gateway base URL, for example https://api.vantar.example. */
  vantarUrl: string;
  agentId: string;
  /** Long-lived agent token. Held only by vantar-link. */
  agentToken: string;
  /** OpenClaw Gateway base URL on the internal network, for example http://openclaw:18789. */
  openclawUrl: string;
  /** OpenClaw Gateway token: an operator credential for OpenClaw, not a Vantar credential. */
  openclawToken: string;
  /** OpenAI-compatible agent target, for example "openclaw/default". */
  openclawAgent: string;
  /** Shared secret OpenClaw sends to the forwarder as a bearer token. Not a Vantar credential. */
  linkToken: string;
  /** Forwarder bind address. Loopback unless set to the internal-network interface. */
  listenHost: string;
  listenPort: number;
  maxRunSeconds: number;
  maxToolCalls: number;
  pollSeconds: number;
  resumeSeconds: number;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const AGENT_TOKEN = /^vat_[A-Za-z0-9_-]{43}$/;
const FORBIDDEN_ENV = ["VANTAR_AGENT_TOKEN", "OPENCLAW_GATEWAY_TOKEN", "LINK_MCP_TOKEN"];
/** Printable ASCII without spaces, so the token is safe in an HTTP header. */
const LINK_TOKEN = /^[\x21-\x7e]{32,256}$/;

export type Env = Record<string, string | undefined>;
export type ReadSecret = (path: string) => string;

export function readConfig(env: Env, readSecret: ReadSecret): LinkConfig {
  for (const name of FORBIDDEN_ENV) {
    if (env[name] !== undefined) throw new Error(`${name} must not be set; mount the value as a Docker secret file`);
  }
  const allowHttp = env.VANTAR_ALLOW_HTTP === "true";
  const vantarUrl = baseUrl(required(env, "VANTAR_URL"), "VANTAR_URL", allowHttp);
  const agentId = required(env, "VANTAR_AGENT_ID");
  if (!ID.test(agentId)) throw new Error("VANTAR_AGENT_ID is invalid");

  const agentToken = readSecret(env.VANTAR_AGENT_TOKEN_FILE ?? "/run/secrets/vantar_agent_token").trim();
  if (!AGENT_TOKEN.test(agentToken)) throw new Error("agent token file does not hold a well-formed agent token");
  const openclawToken = readSecret(env.OPENCLAW_GATEWAY_TOKEN_FILE ?? "/run/secrets/openclaw_gateway_token").trim();
  if (openclawToken.length < 32 || /\s/.test(openclawToken)) throw new Error("OpenClaw gateway token file is invalid");
  if (openclawToken === agentToken) throw new Error("OpenClaw gateway token must differ from the agent token");
  const linkToken = readSecret(env.LINK_MCP_TOKEN_FILE ?? "/run/secrets/link_mcp_token").trim();
  if (!LINK_TOKEN.test(linkToken)) throw new Error("link MCP token file is invalid (32 to 256 printable characters, no spaces)");
  if (linkToken === agentToken || linkToken === openclawToken) throw new Error("link MCP token must differ from the agent and gateway tokens");

  return {
    vantarUrl,
    agentId,
    agentToken,
    openclawUrl: baseUrl(env.OPENCLAW_URL ?? "http://openclaw:18789", "OPENCLAW_URL", true),
    openclawToken,
    openclawAgent: env.OPENCLAW_AGENT ?? "openclaw/default",
    linkToken,
    listenHost: env.LINK_LISTEN_HOST ?? "127.0.0.1",
    listenPort: integer(env, "LINK_LISTEN_PORT", 8790, 1, 65535),
    maxRunSeconds: integer(env, "LINK_MAX_RUN_SECONDS", 300, 10, 3600),
    maxToolCalls: integer(env, "LINK_MAX_TOOL_CALLS", 25, 1, 200),
    pollSeconds: integer(env, "LINK_POLL_SECONDS", 15, 1, 3600),
    resumeSeconds: integer(env, "LINK_RESUME_SECONDS", 60, 5, 3600),
  };
}

export function loadConfigFromProcess(): LinkConfig {
  return readConfig(process.env, (path) => readFileSync(path, "utf8"));
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function baseUrl(value: string, name: string, allowHttp: boolean): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) throw new Error(`${name} must use https`);
  if (url.username || url.password || url.search || url.hash) throw new Error(`${name} must not carry credentials, query or fragment`);
  return url.origin + url.pathname.replace(/\/+$/, "");
}

function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  return n;
}
