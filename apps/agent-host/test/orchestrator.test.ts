import assert from "node:assert/strict";
import { test } from "node:test";
import { RunSlot } from "../src/active-run.ts";
import { Orchestrator } from "../src/orchestrator.ts";
import { VantarClient } from "../src/vantar-client.ts";
import { AGENT_ID, BASE, fakeVantar, forwarderFor, scriptedOpenClaw, ticket, type McpCall } from "./fake-vantar.ts";

const WIPE = { name: "intune_device_wipe", arguments: { managedDeviceId: "md-1", reason: "Stolen, ticket T-1" } };

function setup(script: Parameters<typeof scriptedOpenClaw>[1], opts: { maxToolCalls?: number; maxRunMs?: number; tickets?: ReturnType<typeof ticket>[] } = {}) {
  const vantar = fakeVantar(opts.tickets);
  const slot = new RunSlot();
  const openclaw = scriptedOpenClaw(forwarderFor(vantar, slot), script);
  const events: string[] = [];
  const orchestrator = new Orchestrator({
    client: new VantarClient(BASE, AGENT_ID, vantar.agentToken, vantar.fetch),
    launcher: openclaw.launcher,
    slot,
    maxRunMs: opts.maxRunMs ?? 60_000,
    maxToolCalls: opts.maxToolCalls ?? 10,
    resumeMs: 60_000,
    now: vantar.now,
    log: (e) => events.push(e),
  });
  return { vantar, slot, openclaw, orchestrator, events };
}

const complete = async (mcp: McpCall, input: { ticketId: string }) => {
  await mcp("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "openclaw", version: "x" } });
  await mcp("tools/list");
  await mcp("tools/call", { name: "ticket_get", arguments: {} });
  return `Ticket: ${input.ticketId}  Owner: alex  Status: COMPLETE\n\nFindings: ok`;
};

test("[UC-01] a run gets only the ticket ID, its MCP calls are mediated, and the session is reported and closed", async () => {
  const { vantar, openclaw, orchestrator, slot } = setup(complete);
  const outcome = await orchestrator.tick();

  assert.deepEqual(outcome, { ticketId: "T-1", sessionId: "ses-1", status: "COMPLETE", closeReason: "COMPLETE", toolCalls: 1 });
  assert.deepEqual(openclaw.inputs, [{ ticketId: "T-1", sessionKey: "vantar-ticket-T-1", resume: false }]);
  assert.equal(vantar.pipelineCalls.length, 1);
  assert.equal(vantar.pipelineCalls[0].operation, "ticket.get");
  assert.equal(vantar.reports[0].status, "COMPLETE");
  assert.match(vantar.reports[0].reportText, /^Ticket: T-1/);
  assert.deepEqual(vantar.closes, [{ sessionId: "ses-1", reason: "COMPLETE" }]);
  assert.equal(slot.current, null);
});

test("[SEC-01] OpenClaw never receives a Vantar token, and each token goes only to its own routes", async () => {
  const { vantar, openclaw, orchestrator } = setup(complete);
  await orchestrator.tick();
  const sessionToken = vantar.requests.find((r) => r.path === "/mcp")!.authorization!.replace("Bearer ", "");
  assert.match(sessionToken, /^vst_/);
  for (const text of openclaw.seen) {
    assert.ok(!text.includes(vantar.agentToken), "agent token reached OpenClaw");
    assert.ok(!text.includes(sessionToken), "session token reached OpenClaw");
    assert.ok(!/vat_|vst_/.test(text), "a Vantar token reached OpenClaw");
  }
  for (const r of vantar.requests) {
    const expected = r.path === "/mcp" || r.path === "/agent/reports" ? `Bearer ${sessionToken}` : `Bearer ${vantar.agentToken}`;
    assert.equal(r.authorization, expected, r.path);
  }
});

test("works through assigned tickets one at a time, then is idle", async () => {
  const { orchestrator } = setup(complete);
  assert.equal((await orchestrator.tick())?.ticketId, "T-1");
  assert.equal((await orchestrator.tick())?.ticketId, "T-2");
  assert.equal(await orchestrator.tick(), null);
});

test("[UC-02] a pending wipe keeps the session, and the ticket is resumed with the same session", async () => {
  const { vantar, openclaw, orchestrator } = setup(async (mcp, input) => {
    if (!input.resume) {
      await mcp("tools/call", WIPE);
      return "Ticket: T-1  Status: PENDING_APPROVAL";
    }
    await mcp("tools/call", { name: "approval_status", arguments: { approvalId: "apr-1" } });
    return "Ticket: T-1  Status: COMPLETE";
  }, { tickets: [ticket("T-1", "alex@acme.test")] });

  const first = await orchestrator.tick();
  assert.equal(first?.closeReason, "PENDING_APPROVAL");
  assert.deepEqual(orchestrator.pendingTickets, ["T-1"]);
  const sessionToken = vantar.requests.find((r) => r.path === "/mcp")!.authorization!.replace("Bearer ", "");
  assert.equal(vantar.isSessionValid(sessionToken), true);

  assert.equal(await orchestrator.tick(), null, "not resumed before the resume delay");
  vantar.advance(61_000);
  vantar.setApprovalState("COMPLETED");
  const second = await orchestrator.tick();
  assert.deepEqual(openclaw.inputs.map((i) => [i.ticketId, i.sessionKey, i.resume]), [["T-1", "vantar-ticket-T-1", false], ["T-1", "vantar-ticket-T-1", true]]);
  assert.equal(second?.status, "COMPLETE");
  assert.equal(second?.sessionId, first?.sessionId);
  assert.equal(vantar.pipelineCalls[1].sessionToken, sessionToken);
  assert.deepEqual(vantar.closes.map((c) => c.reason), ["PENDING_APPROVAL", "COMPLETE"]);
  assert.equal(vantar.isSessionValid(sessionToken), false);
  assert.deepEqual(orchestrator.pendingTickets, []);
});

test("the agent's status is checked against what the run saw", async () => {
  const claimPending = setup(async (mcp) => {
    await mcp("tools/call", { name: "ticket_get", arguments: {} });
    return "Status: PENDING_APPROVAL";
  });
  assert.equal((await claimPending.orchestrator.tick())?.status, "ESCALATE", "PENDING_APPROVAL without an observed approval");

  const claimComplete = setup(async (mcp) => {
    await mcp("tools/call", WIPE);
    return "Status: COMPLETE";
  });
  assert.equal((await claimComplete.orchestrator.tick())?.status, "PENDING_APPROVAL", "COMPLETE while an approval is still pending");

  const noStatus = setup(async () => "I am done, trust me.");
  assert.equal((await noStatus.orchestrator.tick())?.status, "ESCALATE", "no status line");

  const blocked = setup(async () => "Status: BLOCKED");
  assert.equal((await blocked.orchestrator.tick())?.closeReason, "BLOCKED");
});

test("[SEC-12] a run over its tool-call budget is stopped, refused further calls, and its session closed with a reason", async () => {
  let afterStop: { status: number } | null = null;
  const { vantar, orchestrator, slot } = setup(async (mcp, input) => {
    for (let i = 0; i < 5; i++) {
      const r = await mcp("tools/call", { name: "ticket_get", arguments: {} });
      if (r.json?.error) {
        assert.equal(r.json.error.code, -32000);
        assert.equal(input.signal.aborted, true);
        afterStop = await mcp("tools/list");
        throw new Error("aborted");
      }
    }
    return "Status: COMPLETE";
  }, { maxToolCalls: 3 });

  const outcome = await orchestrator.tick();
  assert.equal(vantar.pipelineCalls.length, 3, "exactly the budget reached Vantar");
  assert.equal(afterStop!.status, 503, "a stopped run reaches nothing");
  assert.deepEqual({ status: outcome?.status, closeReason: outcome?.closeReason }, { status: "ESCALATE", closeReason: "ESCALATED" });
  assert.match(vantar.reports[0].reportText, /tool-call budget of 3/);
  assert.equal(slot.current, null);
  const sessionToken = vantar.requests.find((r) => r.path === "/mcp")!.authorization!.replace("Bearer ", "");
  assert.equal(vantar.isSessionValid(sessionToken), false);
});

test("a run over its maximum duration is stopped and closed as TIMEOUT", async () => {
  const { vantar, orchestrator } = setup(
    (_mcp, input) => new Promise((_resolve, reject) => input.signal.addEventListener("abort", () => reject(new Error("aborted")))),
    { maxRunMs: 30 },
  );
  const outcome = await orchestrator.tick();
  assert.deepEqual({ status: outcome?.status, closeReason: outcome?.closeReason }, { status: "ESCALATE", closeReason: "TIMEOUT" });
  assert.match(vantar.reports[0].reportText, /maximum duration/);
});

test("a failed OpenClaw run is escalated and its session closed", async () => {
  const { vantar, orchestrator } = setup(async () => {
    throw new Error("OpenClaw down");
  });
  const outcome = await orchestrator.tick();
  assert.equal(outcome?.closeReason, "ESCALATED");
  assert.equal(vantar.closes.length, 1);
});

test("a pending ticket whose session is about to expire is dropped, not resumed", async () => {
  const { vantar, openclaw, orchestrator, events } = setup(async (mcp) => {
    await mcp("tools/call", WIPE);
    return "Status: PENDING_APPROVAL";
  }, { tickets: [ticket("T-1", "alex@acme.test")] });
  await orchestrator.tick();
  vantar.advance(15 * 60_000);
  assert.equal(await orchestrator.tick(), null);
  assert.deepEqual(orchestrator.pendingTickets, []);
  assert.ok(events.includes("pending_session_expired"));
  assert.equal(openclaw.inputs.length, 1);
});

test("an MCP request outside any run is refused without reaching Vantar", async () => {
  const { vantar, openclaw } = setup(complete);
  const res = await openclaw.mcp("tools/list");
  assert.equal(res.status, 503);
  assert.equal(vantar.requests.length, 0);
});
