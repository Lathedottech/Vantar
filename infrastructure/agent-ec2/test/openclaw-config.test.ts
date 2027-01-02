// C-007: the committed OpenClaw config, image and compose service keep the agent locked down.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(REPO, p), "utf8").replace(/\r\n/g, "\n");
const raw = read("agent/sd-support/config/openclaw.json");
const cfg = JSON.parse(raw);
const dockerfile = read("infrastructure/agent-ec2/openclaw/Dockerfile");
const compose = read("infrastructure/agent-ec2/compose/compose.yaml");

test("tool policy: minimal profile, MCP only, built-ins denied, no tool search", () => {
  assert.deepEqual(cfg.tools, { profile: "minimal", alsoAllow: ["bundle-mcp"], toolSearch: false, deny: ["group:openclaw"] });
  assert.deepEqual(Object.keys(cfg.mcp.servers), ["vantar"]);
  assert.equal(cfg.mcp.servers.vantar.url, "http://vantar-link:8790/mcp");
});

test("only the Bedrock plugin loads; memory, bundled skills, telemetry and updates are off", () => {
  assert.deepEqual(cfg.plugins.allow, ["amazon-bedrock"]);
  assert.equal(cfg.plugins.slots.memory, "none");
  assert.equal(cfg.plugins.entries["memory-core"].enabled, false);
  assert.equal(cfg.plugins.entries["amazon-bedrock"].config.discovery.enabled, false);
  assert.deepEqual(cfg.skills.allowBundled, []);
  assert.deepEqual(cfg.agents.defaults.skills, ["sd-support"]);
  assert.equal(cfg.telemetry.enabled, false);
  assert.equal(cfg.update.checkOnStart, false);
  assert.equal(cfg.diagnostics.otel.enabled, false);
});

test("model: Bedrock EU profiles only, through the proxy, capped output, primary in catalog", () => {
  assert.equal(cfg.models.mode, "replace");
  assert.deepEqual(Object.keys(cfg.models.providers), ["amazon-bedrock"]);
  const p = cfg.models.providers["amazon-bedrock"];
  assert.equal(p.baseUrl, "https://bedrock-runtime.eu-central-1.amazonaws.com");
  assert.equal(p.auth, "aws-sdk");
  assert.deepEqual(p.request.proxy, { mode: "env-proxy" });
  for (const m of p.models) {
    assert.match(m.id, /^eu\.anthropic\.claude-haiku-/);
    assert.equal(m.maxTokens, 1024);
  }
  const primary = cfg.agents.defaults.model.primary.replace(/^amazon-bedrock\//, "");
  assert.ok(p.models.some((m: any) => m.id === primary));
});

test("no secret value in the config; tokens come from the environment set by the entrypoint", () => {
  assert.equal(cfg.gateway.auth.token, "${OPENCLAW_GATEWAY_TOKEN}");
  assert.equal(cfg.mcp.servers.vantar.headers.Authorization, "Bearer ${LINK_MCP_TOKEN}");
  assert.doesNotMatch(raw, /vat_|vst_|AKIA|ASIA|secret/i);
});

test("image: pinned base digest and plugin version, read-only config, no IMDS, no auto-update", () => {
  assert.match(dockerfile, /^FROM ghcr\.io\/openclaw\/openclaw:2026\.12\.15@sha256:[0-9a-f]{64}$/m);
  assert.match(dockerfile, /npm:@openclaw\/amazon-bedrock-provider@2026\.12\.15/);
  for (const env of ["OPENCLAW_CONFIG_READONLY=1", "OPENCLAW_NO_AUTO_UPDATE=1", "AWS_EC2_METADATA_DISABLED=true", "AWS_SHARED_CREDENTIALS_FILE=/dev/null"]) {
    assert.ok(dockerfile.includes(env), env);
  }
  assert.match(dockerfile, /^USER node$/m);
});

test("compose: Bedrock keys mounted read-only; vantar-link waits for a healthy OpenClaw", () => {
  assert.match(compose, /\/run\/bedrock:ro/);
  assert.match(compose, /openclaw:\n        condition: service_healthy/);
});
