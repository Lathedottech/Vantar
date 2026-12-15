import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSessionContext } from "../src/session-service.ts";
import { hashToken } from "../src/tokens.ts";
import { setup, ticket } from "./helpers.ts";

function open(ctx = setup()) {
  const agentToken = ctx.agents.issueAgentToken("agent-a");
  const created = ctx.service.createSession(agentToken);
  assert.ok(created);
  return { ...ctx, agentToken, created };
}

const INVALID = { ok: false, code: "SESSION_INVALID" };

test("[SEC-01] happy path: session bound to next assigned ticket, identity from ticket", () => {
  const { created, service, sessionStore, deps } = open();
  assert.equal(created.ticketId, "T-1");
  assert.match(created.sessionToken, /^vst_[A-Za-z0-9_-]{43}$/);
  assert.equal(created.expiresAt, new Date(deps.clock.now() + 900_000).toISOString());
  assert.deepEqual(Object.keys(created).sort(), ["expiresAt", "sessionId", "sessionToken", "ticketId"]);
  const rec = sessionStore.get(created.sessionId)!;
  assert.equal(rec.tokenHash, hashToken(created.sessionToken));
  assert.ok(!JSON.stringify(sessionStore.list()).includes(created.sessionToken));
  assert.deepEqual(rec.delegatedIdentity, { upn: "alice@example.test", objectId: "oid-T-1", assertedBy: "vantar-ticket-registry" });
  assert.equal(service.validateSession(created.sessionToken, "T-1").ok, true);
});

test("session TTL comes from config", () => {
  const { created, deps } = open(setup(undefined, 60));
  assert.equal(created.expiresAt, new Date(deps.clock.now() + 60_000).toISOString());
});

test("[SEC-01] createSession returns null for missing, unknown, revoked and disabled agent tokens", () => {
  const ctx = setup();
  const token = ctx.agents.issueAgentToken("agent-a");
  assert.equal(ctx.service.createSession(undefined), null);
  assert.equal(ctx.service.createSession("vat_" + "B".repeat(43)), null);
  ctx.agents.setStatus("agent-a", "DISABLED");
  assert.equal(ctx.service.createSession(token), null);
  ctx.agents.setStatus("agent-a", "ACTIVE");
  ctx.agents.revokeAgentToken("agent-a");
  assert.equal(ctx.service.createSession(token), null);
});

test("createSession returns null when no ticket is assigned", () => {
  const ctx = setup();
  const tokenB = ctx.agents.issueAgentToken("agent-b");
  assert.equal(ctx.service.createSession(tokenB), null);
});

test("createSession skips unworkable tickets and tickets assigned to other agents", () => {
  const ctx = setup([ticket("T-9", "agent-b", "x@example.test"), ticket("T-1", "agent-a", "a@example.test", "RESOLVED"), ticket("T-2", "agent-a", "b@example.test")]);
  const token = ctx.agents.issueAgentToken("agent-a");
  assert.equal(ctx.service.createSession(token)?.ticketId, "T-2");
});

test("[SEC-02] caller-supplied ticket and identity are ignored", () => {
  const ctx = setup();
  const token = ctx.agents.issueAgentToken("agent-a");
  const hostile = { agentToken: token, ticketId: "T-2", upn: "ceo@example.test", delegatedIdentity: { upn: "ceo@example.test" } };
  const call = ctx.service.createSession as (...args: unknown[]) => ReturnType<typeof ctx.service.createSession>;
  const created = call.call(ctx.service, token, hostile);
  assert.equal(created?.ticketId, "T-1");
  assert.equal(ctx.sessionStore.get(created!.sessionId)!.delegatedIdentity.upn, "alice@example.test");
});

test("[SEC-02] buildSessionContext uses server data only and ignores extra fields", () => {
  const { created, sessionStore } = open();
  const rec = sessionStore.get(created.sessionId)!;
  const polluted = { ...rec, upn: "ceo@example.test", requester: { upn: "ceo@example.test" } } as typeof rec;
  const clean = buildSessionContext(rec);
  assert.deepEqual(buildSessionContext(polluted), clean);
  assert.deepEqual(Object.keys(clean).sort(), ["agentId", "delegatedIdentity", "sessionId", "ticketId"]);
  assert.equal(clean.delegatedIdentity.upn, "alice@example.test");
});

test("[SEC-01] validateSession rejects missing, malformed and unknown tokens without throwing", () => {
  const { service } = open();
  for (const bad of [undefined, null, "", 7, {}, [], "vst_", "vst_short", "vat_" + "A".repeat(43), "vst_" + "A".repeat(43)]) {
    assert.deepEqual(service.validateSession(bad), INVALID);
  }
  const hostile = { toString() { throw new Error("x"); } };
  assert.deepEqual(service.validateSession(hostile, hostile), INVALID);
});

test("[SEC-01] validateSession rejects expired session", () => {
  const { service, created, advance } = open();
  advance(899_999);
  assert.equal(service.validateSession(created.sessionToken).ok, true);
  advance(1);
  assert.deepEqual(service.validateSession(created.sessionToken), INVALID);
});

test("[SEC-01] validateSession rejects closed session for every non-resumable reason", () => {
  for (const reason of ["COMPLETE", "ESCALATED", "BLOCKED", "TIMEOUT"] as const) {
    const { service, created } = open();
    assert.equal(service.closeSession(created.sessionId, reason), true);
    assert.equal(service.validateSession(created.sessionToken).ok, false, reason);
    assert.equal(service.closeSession(created.sessionId, reason), false);
  }
});

test("PENDING_APPROVAL close keeps session resumable until expiry", () => {
  const { service, created, advance } = open();
  assert.equal(service.closeSession(created.sessionId, "PENDING_APPROVAL"), true);
  assert.equal(service.validateSession(created.sessionToken, "T-1").ok, true);
  advance(900_000);
  assert.equal(service.validateSession(created.sessionToken).ok, false);
});

test("closeSession rejects unknown session and unknown reason", () => {
  const { service, created } = open();
  assert.equal(service.closeSession("nope", "COMPLETE"), false);
  assert.equal(service.closeSession(created.sessionId, "WHATEVER" as never), false);
  assert.equal(service.validateSession(created.sessionToken).ok, true);
});

test("[SEC-01] validateSession rejects when agent is disabled after creation", () => {
  const { service, created, agents } = open();
  agents.setStatus("agent-a", "DISABLED");
  assert.equal(service.validateSession(created.sessionToken).ok, false);
});

test("[SEC-01] validateSession rejects when agent token is revoked or replaced after creation", () => {
  const a = open();
  a.agents.revokeAgentToken("agent-a");
  assert.equal(a.service.validateSession(a.created.sessionToken).ok, false);
  const b = open();
  b.agents.issueAgentToken("agent-a");
  assert.equal(b.service.validateSession(b.created.sessionToken).ok, false);
});

test("[SEC-02] session token cannot be used for another ticket", () => {
  const { service, created } = open();
  assert.equal(service.validateSession(created.sessionToken, "T-2").ok, false);
  assert.equal(service.validateSession(created.sessionToken, "").ok, false);
  assert.equal(service.validateSession(created.sessionToken, 1).ok, false);
  assert.equal(service.validateSession(created.sessionToken, "T-1").ok, true);
});

test("an open ticket is not handed out twice; blocked tickets can be retried", () => {
  const ctx = open();
  assert.equal(ctx.service.createSession(ctx.agentToken)?.ticketId, "T-2");
  ctx.service.closeSession(ctx.created.sessionId, "BLOCKED");
  assert.equal(ctx.service.createSession(ctx.agentToken)?.ticketId, "T-1");
});
