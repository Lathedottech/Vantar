import assert from "node:assert/strict";
import { test } from "node:test";
import { ActiveRun, RunSlot } from "../src/active-run.ts";
import { createForwarder, type ForwardRequest } from "../src/forwarder.ts";

const SESSION = { sessionId: "ses-1", sessionToken: "vst_" + "S".repeat(43), ticketId: "T-1", expiresAt: Date.now() + 60_000 };
const URL_MCP = "https://vantar.test/mcp";
const LINK_TOKEN = "l".repeat(40);
const CALLER = { authorization: `Bearer ${LINK_TOKEN}` };

/** Upstream that records what it received and answers with fixed bytes. */
function upstream(reply: { status?: number; body?: string; headers?: Record<string, string> } = {}) {
  const seen: { url: string; headers: Headers; body: Buffer }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    seen.push({ url: String(url), headers: new Headers(init.headers), body: Buffer.from(init.body as Uint8Array) });
    return new Response(reply.body ?? '{"jsonrpc":"2.0","id":1,"result":{}}', {
      status: reply.status ?? 200,
      headers: reply.headers ?? { "content-type": "application/json", "set-cookie": "a=b", "x-internal": "1" },
    });
  }) as typeof fetch;
  return { seen, fetchImpl };
}

function setup(reply?: Parameters<typeof upstream>[0], maxToolCalls = 5) {
  const up = upstream(reply);
  const slot = new RunSlot();
  const run = new ActiveRun(SESSION, maxToolCalls);
  slot.open(run);
  const forward = createForwarder({ vantarMcpUrl: URL_MCP, slot, callerToken: LINK_TOKEN, fetch: up.fetchImpl, maxResponseBytes: 2048 });
  return { up, slot, run, forward };
}

const req = (body: string, headers: Record<string, string> = {}): ForwardRequest => ({
  method: "POST",
  path: "/mcp",
  headers: { "content-type": "application/json", ...CALLER, ...headers },
  body: Buffer.from(body),
});

test("[C-006] request and response bodies are relayed byte for byte", async () => {
  // Unusual but valid JSON: spacing, key order, unicode escapes and a duplicate-looking key name.
  const requestBody = '{ "method" : "tools/call", "jsonrpc":"2.0", "id":"a\\u0001", "params":{"name":"ticket_get","arguments":{}} }';
  const responseBody = '{"jsonrpc":"2.0",  "id":"a\\u0001","result":{"content":[{"type":"text","text":"x\\ny"}],"isError":false}}';
  const { up, forward } = setup({ body: responseBody, headers: { "content-type": "application/json; charset=utf-8" } });
  const res = await forward(req(requestBody));
  assert.ok(up.seen[0].body.equals(Buffer.from(requestBody)), "request bytes changed");
  assert.ok(Buffer.from(res.body).equals(Buffer.from(responseBody)), "response bytes changed");
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "application/json; charset=utf-8");
});

test("[C-006] relays upstream error statuses unchanged", async () => {
  const { forward } = setup({ status: 401, body: "" , headers: {} });
  assert.equal((await forward(req('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'))).status, 401);
});

test("[SEC-01] OpenClaw's link token and other headers are dropped; the session token is attached", async () => {
  const { up, forward } = setup();
  const res = await forward(req('{"jsonrpc":"2.0","id":1,"method":"tools/list"}', {
    cookie: "c=1",
    "x-forwarded-for": "1.2.3.4",
    host: "evil.example",
    "mcp-protocol-version": "2025-11-25",
  }));
  const h = up.seen[0].headers;
  assert.equal(h.get("authorization"), `Bearer ${SESSION.sessionToken}`);
  assert.ok(![...h.values()].some((v) => v.includes(LINK_TOKEN)), "the link token never reaches Vantar");
  assert.equal(h.get("cookie"), null);
  assert.equal(h.get("x-forwarded-for"), null);
  assert.equal(h.get("mcp-protocol-version"), "2025-11-25");
  assert.equal(up.seen[0].url, URL_MCP);
  assert.deepEqual(Object.keys(res.headers), ["content-type"], "only allowlisted response headers return to OpenClaw");
  assert.ok(!JSON.stringify(res.headers).includes("vst_"));
});

test("tool calls count against the budget; other methods do not", async () => {
  const { up, run, forward } = setup(undefined, 2);
  const call = '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"ticket_get"}}';
  await forward(req('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'));
  await forward(req(call));
  await forward(req(call));
  assert.equal(run.toolCalls, 2);
  const over = await forward(req(call));
  assert.deepEqual(JSON.parse(Buffer.from(over.body).toString()), { jsonrpc: "2.0", id: 7, error: { code: -32000, message: "Tool-call budget exhausted. The run is stopped." } });
  assert.equal(run.stopReason, "TOOL_BUDGET");
  assert.equal((await forward(req('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'))).status, 503);
  assert.equal(up.seen.length, 3, "nothing reaches Vantar after the budget is exhausted");
});

test("pending approvals are observed from results without changing them", async () => {
  const pending = '{"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"requestId":"r","decisionId":"d","decision":"REQUIRE_APPROVAL","state":"PENDING_APPROVAL","approvalId":"apr-9","retryAfterSeconds":30}}}';
  const { run, forward } = setup({ body: pending });
  const res = await forward(req('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"intune_device_wipe"}}'));
  assert.equal(Buffer.from(res.body).toString(), pending);
  assert.equal(run.hasPendingApproval, true);
  run.observeResult({ approvalId: "apr-9", state: "COMPLETED" });
  assert.equal(run.hasPendingApproval, false);
});

test("refuses requests outside a run, wrong paths and methods, and oversized bodies, with no upstream call", async () => {
  const { up, slot, run, forward } = setup();
  assert.equal((await forward({ ...req("{}"), path: "/agent/sessions" })).status, 404);
  assert.equal((await forward({ ...req("{}"), path: "/mcp/../agent/sessions" })).status, 404);
  assert.equal((await forward({ ...req("{}"), method: "GET" })).status, 405);
  assert.equal((await forward(req("x".repeat(70_000)))).status, 413);
  slot.close(run);
  assert.equal((await forward(req('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'))).status, 503);
  assert.equal(up.seen.length, 0);
});

test("upstream failures and oversized responses become 502 without details", async () => {
  const failing = (async () => { throw new Error("connect ECONNREFUSED secret-host"); }) as unknown as typeof fetch;
  const slot = new RunSlot();
  slot.open(new ActiveRun(SESSION, 5));
  const res = await createForwarder({ vantarMcpUrl: URL_MCP, slot, callerToken: LINK_TOKEN, fetch: failing })(req("{}"));
  assert.equal(res.status, 502);
  assert.equal(res.body.byteLength, 0);

  const big = setup({ body: "x".repeat(5000) });
  assert.equal((await big.forward(req("{}"))).status, 502);
});

test("[C-006 review] callers without the link token are refused before anything else, with no upstream call", async () => {
  const { up, run, forward } = setup();
  const call = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ticket_get"}}';
  for (const authorization of [undefined, "", `Bearer ${"x".repeat(40)}`, `Bearer ${LINK_TOKEN}x`, `bearer ${LINK_TOKEN}`, LINK_TOKEN, `Bearer ${SESSION.sessionToken}`]) {
    const headers: Record<string, string | undefined> = { "content-type": "application/json", authorization };
    const res = await forward({ method: "POST", path: "/mcp", headers, body: Buffer.from(call) });
    assert.equal(res.status, 401, `authorization ${JSON.stringify(authorization)}`);
    assert.equal(res.headers["www-authenticate"], "Bearer");
  }
  assert.equal(up.seen.length, 0);
  assert.equal(run.toolCalls, 0, "refused callers use none of the budget");
  assert.equal((await forward(req(call))).status, 200);
});

test("[C-006 review] the link token must be long enough", () => {
  assert.throws(() => createForwarder({ vantarMcpUrl: URL_MCP, slot: new RunSlot(), callerToken: "short" }), /at least 32/);
});

test("[C-006 review] batches and non-object bodies are refused and never counted or forwarded", async () => {
  const { up, run, forward } = setup(undefined, 1);
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ticket_get" } };
  for (const body of [JSON.stringify([call, call]), JSON.stringify([]), "not json", '"tools/call"', "null", "42", ""]) {
    const res = await forward(req(body));
    assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
    assert.deepEqual(JSON.parse(Buffer.from(res.body).toString()), { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
  }
  assert.equal(up.seen.length, 0, "nothing reached Vantar");
  assert.equal(run.toolCalls, 0);
  assert.equal(run.stopped, false);
  // The single budgeted call still works, and the next one is stopped by the budget.
  assert.equal((await forward(req(JSON.stringify(call)))).status, 200);
  assert.equal(JSON.parse(Buffer.from((await forward(req(JSON.stringify(call)))).body).toString()).error.code, -32000);
  assert.equal(up.seen.length, 1);
});
