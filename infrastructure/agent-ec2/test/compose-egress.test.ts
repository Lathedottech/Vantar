// C-004: static checks on the compose project and the egress allowlists.
// The Bedrock allowlist is pinned here on purpose: changing it means changing this test,
// and both files are owned by Team A in CODEOWNERS, so every allowlist change is flagged for A.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const compose = read("compose/compose.yaml");
const squid = read("egress/squid.conf");

/** Splits the services block into { name: text } by two-space indented keys. */
function services(): Record<string, string> {
  const block = compose.slice(compose.indexOf("\nservices:\n") + 11, compose.indexOf("\nvolumes:\n"));
  const out: Record<string, string> = {};
  for (const part of block.split(/\n(?=  [a-z-]+:\n)/)) {
    const name = /^\s*([a-z-]+):/.exec(part)?.[1];
    if (name) out[name] = part;
  }
  return out;
}

test("compose defines exactly the three containers", () => {
  assert.deepEqual(Object.keys(services()).sort(), ["egress-proxy", "openclaw", "vantar-link"]);
});

test("agent_internal is internal; only the proxy joins the egress network", () => {
  assert.match(compose, /agent_internal:\n    internal: true/);
  const s = services();
  assert.match(s["egress-proxy"], /\n      egress:/);
  assert.doesNotMatch(s.openclaw, /\n      egress:/);
  assert.doesNotMatch(s["vantar-link"], /\n      egress:/);
});

test("no Docker socket, host network, privileges, published ports or added capabilities", () => {
  for (const bad of [/docker\.sock/, /network_mode/, /privileged/, /^\s+ports:/m, /cap_add/, /pid:\s*host/, /devices:/]) {
    assert.doesNotMatch(compose, bad, String(bad));
  }
  for (const [name, text] of Object.entries(services())) {
    assert.match(text, /<<: \*hardening/, `${name} must use the hardening block`);
  }
  assert.match(compose, /read_only: true/);
  assert.match(compose, /cap_drop: \[ALL\]/);
  assert.match(compose, /no-new-privileges:true/);
});

test("tokens are Docker secrets, never environment values", () => {
  assert.doesNotMatch(compose, /(VANTAR_AGENT_TOKEN|OPENCLAW_GATEWAY_TOKEN|LINK_MCP_TOKEN|AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|AWS_BEARER_TOKEN_BEDROCK)\s*:/);
  const s = services();
  assert.match(s["vantar-link"], /secrets: \[vantar_agent_token, openclaw_gateway_token, link_mcp_token\]/);
  assert.doesNotMatch(s.openclaw, /vantar_agent_token/, "OpenClaw never gets the Vantar agent token");
});

test("container addresses in compose match the proxy's source ACLs", () => {
  const s = services();
  assert.match(s.openclaw, /ipv4_address: 172\.30\.10\.10/);
  assert.match(s["vantar-link"], /ipv4_address: 172\.30\.10\.11/);
  assert.match(squid, /acl openclaw src 172\.30\.10\.10\/32/);
  assert.match(squid, /acl vantar_link src 172\.30\.10\.11\/32/);
});

test("the Bedrock allowlist is exactly the Frankfurt runtime host", () => {
  assert.equal(read("egress/bedrock.allowlist"), "bedrock-runtime.eu-central-1.amazonaws.com\n");
});

test("the gateway allowlist example is one exact execute-api host", () => {
  assert.match(read("egress/gateway.allowlist.example"), /^[a-z0-9]{10}\.execute-api\.eu-central-1\.amazonaws\.com\n$/);
});

test("squid allows only CONNECT to port 443, per source, and denies everything else", () => {
  const rules = squid.split("\n").filter((l) => l.startsWith("http_access"));
  assert.deepEqual(rules, [
    "http_access deny !CONNECT",
    "http_access deny !https_port",
    "http_access deny blocked_dst",
    "http_access allow openclaw bedrock",
    "http_access allow vantar_link gateway",
    "http_access deny all",
  ]);
  assert.match(squid, /acl bedrock dstdomain -n /);
  assert.match(squid, /acl gateway dstdomain -n /);
  assert.match(squid, /acl blocked_dst dst 169\.254\.0\.0\/16/);
  assert.match(squid, /access_log stdio:\/dev\/stdout/);
  assert.match(squid, /cache deny all/);
});
