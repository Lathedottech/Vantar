import assert from "node:assert/strict";
import { test } from "node:test";
import { hashToken } from "../src/tokens.ts";
import { setup } from "./helpers.ts";

test("[SEC-01] issued agent token has vat_ prefix and only its hash is stored", () => {
  const { agents, agentStore } = setup();
  const token = agents.issueAgentToken("agent-a");
  assert.match(token, /^vat_[A-Za-z0-9_-]{43}$/);
  assert.equal(agentStore.get("agent-a")?.tokenHash, hashToken(token));
  assert.ok(!JSON.stringify(agentStore.list()).includes(token));
  assert.equal(agents.authenticate(token)?.agentId, "agent-a");
});

test("[SEC-01] authenticate rejects missing and malformed tokens", () => {
  const { agents } = setup();
  agents.issueAgentToken("agent-a");
  for (const bad of [undefined, null, "", 42, {}, "vat_", "vat_short", "xyz_" + "A".repeat(43), "vat_" + "!".repeat(43), "vat_" + "A".repeat(44)]) {
    assert.equal(agents.authenticate(bad), null);
  }
});

test("[SEC-01] authenticate rejects unknown token", () => {
  const { agents } = setup();
  agents.issueAgentToken("agent-a");
  assert.equal(agents.authenticate("vat_" + "A".repeat(43)), null);
});

test("[SEC-01] authenticate rejects revoked token", () => {
  const { agents } = setup();
  const token = agents.issueAgentToken("agent-a");
  agents.revokeAgentToken("agent-a");
  assert.equal(agents.authenticate(token), null);
});

test("[SEC-01] authenticate rejects token of disabled agent", () => {
  const { agents } = setup();
  const token = agents.issueAgentToken("agent-a");
  agents.setStatus("agent-a", "DISABLED");
  assert.equal(agents.authenticate(token), null);
});

test("[SEC-01] re-issuing a token invalidates the old one", () => {
  const { agents } = setup();
  const old = agents.issueAgentToken("agent-a");
  const fresh = agents.issueAgentToken("agent-a");
  assert.equal(agents.authenticate(old), null);
  assert.ok(agents.authenticate(fresh));
});
