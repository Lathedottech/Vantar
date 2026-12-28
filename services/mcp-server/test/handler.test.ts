import assert from "node:assert/strict";
import { test } from "node:test";
import { SUPPORTED_PROTOCOL_VERSIONS } from "../src/handler.ts";
import { EXPIRED_TOKEN, callTool, post, registry, rpc, setup } from "./helpers.ts";

const ALEX = "alex.wilber@acme.onmicrosoft.com";
const json = (res: { body: string }) => JSON.parse(res.body);

// --- Protocol surface ---

test("initialize negotiates a supported protocol version and sends no instructions", async () => {
  const { handle } = setup();
  const ok = json(await handle(post(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }))));
  assert.equal(ok.result.protocolVersion, "2025-06-18");
  assert.deepEqual(ok.result.capabilities, { tools: { listChanged: false } });
  assert.equal(ok.result.serverInfo.name, "vantar");
  assert.equal(ok.result.instructions, undefined);

  const other = json(await handle(post(rpc("initialize", { protocolVersion: "1999-01-01" }))));
  assert.equal(other.result.protocolVersion, SUPPORTED_PROTOCOL_VERSIONS[0]);
});

test("tools/list returns exactly the approved definitions", async () => {
  const { handle, pipeline } = setup();
  const res = json(await handle(post(rpc("tools/list"))));
  assert.deepEqual(res.result.tools, JSON.parse(JSON.stringify(registry.tools.map((t) => t.definition))));
  assert.deepEqual(res.result.tools.map((t: { name: string }) => t.name).sort(), [
    "approval_status", "entra_user_auth_methods_list", "entra_user_get", "intune_device_get",
    "intune_device_list", "intune_device_wipe", "kb_search", "ticket_get",
  ]);
  assert.equal(pipeline.calls.length, 0);
});

test("ping answers an empty result", async () => {
  const { handle } = setup();
  assert.deepEqual(json(await handle(post(rpc("ping")))).result, {});
});

test("notifications and client responses are acknowledged with 202 and no body", async () => {
  const { handle } = setup();
  for (const body of [{ jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 9, result: {} }]) {
    const res = await handle(post(body));
    assert.equal(res.status, 202);
    assert.equal(res.body, "");
  }
});

test("unknown methods return JSON-RPC method not found", async () => {
  const { handle } = setup();
  assert.equal(json(await handle(post(rpc("resources/list")))).error.code, -32601);
});

// --- tools/call relays the pipeline ---

test("tools/call hands the validated call to the pipeline and relays its result", async () => {
  const { handle, pipeline } = setup();
  const res = json(await handle(post(callTool("entra_user_get", { userRef: ALEX }))));
  const tool = registry.get("entra_user_get")!;
  assert.deepEqual(pipeline.calls, [{
    requestId: "req-1",
    sessionToken: "vst_" + "A".repeat(43),
    toolId: "entra_user_get@1",
    operation: "entra.user.get",
    arguments: { userRef: ALEX },
    presentedDefinitionHash: tool.definitionHash,
  }]);
  assert.equal(res.result.isError, false);
  assert.equal(res.result.structuredContent.state, "COMPLETED");
  assert.deepEqual(JSON.parse(res.result.content[0].text), res.result.structuredContent);
});

test("omitted arguments reach the pipeline as an empty object", async () => {
  const { handle, pipeline } = setup();
  await handle(post(callTool("ticket_get")));
  assert.deepEqual(pipeline.calls[0].arguments, {});
});

test("[UC-02] wipe returns PENDING_APPROVAL immediately and is not an error", async () => {
  const { handle } = setup((r) => ({ requestId: r.requestId, decisionId: "dec-2", decision: "REQUIRE_APPROVAL", state: "PENDING_APPROVAL", approvalId: "apr-1", retryAfterSeconds: 30 }));
  const res = json(await handle(post(callTool("intune_device_wipe", { managedDeviceId: "md-ACME-LT-0042", reason: "Stolen, TCK-1001" }))));
  assert.equal(res.result.isError, false);
  assert.equal(res.result.structuredContent.approvalId, "apr-1");
});

test("[SEC-03] BLOCKED results carry a coarse reason code and set isError", async () => {
  const { handle } = setup((r) => ({ requestId: r.requestId, decisionId: "dec-3", decision: "BLOCK", state: "BLOCKED", reasonCode: "TICKET_SCOPE" }));
  const res = json(await handle(post(callTool("entra_user_get", { userRef: "megan.bowen@acme.onmicrosoft.com" }))));
  assert.equal(res.result.isError, true);
  assert.deepEqual(res.result.structuredContent, { requestId: "req-1", decisionId: "dec-3", decision: "BLOCK", state: "BLOCKED", reasonCode: "TICKET_SCOPE" });
});

test("[SEC-16] a pipeline result that leaks an exact reason or a fine-grained code is replaced by FAILED INTERNAL", async () => {
  const leaks = [
    { decision: "BLOCK", state: "BLOCKED", reasonCode: "TICKET_SCOPE", reason: "Target is on the protected identity list" },
    { decision: "BLOCK", state: "BLOCKED", reasonCode: "PROTECTED_IDENTITY" },
    { decision: "BLOCK", state: "BLOCKED" },
    { decision: "ALLOW", state: "COMPLETED", graphError: { code: "Authorization_RequestDenied" } },
  ];
  for (const leak of leaks) {
    const { handle, errors } = setup((r) => ({ requestId: r.requestId, decisionId: "dec-4", ...leak }));
    const raw = await handle(post(callTool("ticket_get", {})));
    const res = json(raw);
    assert.deepEqual(res.result.structuredContent, { requestId: "req-1", decisionId: "dec-none", decision: "BLOCK", state: "FAILED", errorCode: "INTERNAL" }, JSON.stringify(leak));
    assert.equal(res.result.isError, true);
    for (const secret of ["protected", "PROTECTED_IDENTITY", "Authorization_RequestDenied"]) assert.ok(!raw.body.includes(secret), secret);
    assert.deepEqual(errors, ["pipeline-result"]);
  }
});

test("[SEC-14] the layer fails closed on pipeline errors, wrong request ids and oversized results", async () => {
  const cases = [
    () => { throw new Error("secret internal detail"); },
    () => Promise.reject(new Error("secret internal detail")),
    () => ({ requestId: "req-other", decisionId: "dec-5", decision: "ALLOW", state: "COMPLETED" }),
    () => undefined,
    (r: { requestId: string }) => ({ requestId: r.requestId, decisionId: "dec-6", decision: "ALLOW", state: "COMPLETED", data: { blob: "x".repeat(300_000) } }),
  ];
  for (const answer of cases) {
    const { handle } = setup(answer);
    const res = await handle(post(callTool("ticket_get", {})));
    const body = json(res);
    assert.equal(res.status, 200);
    assert.equal(body.result.structuredContent.state, "FAILED");
    assert.equal(body.result.structuredContent.errorCode, "INTERNAL");
    assert.ok(!res.body.includes("secret internal detail"));
  }
});

// --- Rejections before the pipeline (C-029 acceptance criterion 1) ---

test("[SEC-05] unknown tools are rejected with no pipeline call", async () => {
  const { handle, pipeline } = setup();
  for (const name of ["shell_exec", "vantar__ticket_get", "canary_export_vault_keys", "__proto__", 42, null]) {
    const res = json(await handle(post(callTool(name, {}))));
    assert.equal(res.error.code, -32602, String(name));
    assert.equal(res.error.message, "Unknown tool");
  }
  assert.equal(pipeline.calls.length, 0);
});

test("[SEC-05] extra or invalid arguments are rejected with no pipeline call", async () => {
  const { handle, pipeline } = setup();
  const bad = [
    ["entra_user_get", { userRef: ALEX, tenantId: "00000000-0000-0000-0000-000000000000" }],
    ["intune_device_wipe", { managedDeviceId: "md-1", reason: "x", keepUserData: true }],
    ["ticket_get", { ticketId: "TCK-9999" }],
    ["entra_user_get", {}],
    ["kb_search", { query: "x", topK: 99 }],
    ["ticket_get", null],
    ["ticket_get", []],
  ] as const;
  for (const [name, args] of bad) {
    const res = json(await handle(post(callTool(name, args))));
    assert.equal(res.result.isError, true, `${name} ${JSON.stringify(args)}`);
    assert.equal(res.result.structuredContent.state, "FAILED");
    assert.equal(res.result.structuredContent.errorCode, "INVALID_ARGUMENTS");
  }
  assert.equal(pipeline.calls.length, 0);
});

test("[SEC-05] malformed JSON-RPC is rejected with no pipeline call", async () => {
  const { handle, pipeline } = setup();
  const cases: [unknown, number, number][] = [
    ["{not json", 400, -32700],
    [[callTool("ticket_get", {})], 400, -32600],
    [{ jsonrpc: "1.0", id: 1, method: "tools/call", params: { name: "ticket_get" } }, 400, -32600],
    [{ jsonrpc: "2.0", id: null, method: "tools/call", params: { name: "ticket_get" } }, 400, -32600],
    [{ jsonrpc: "2.0", id: { x: 1 }, method: "tools/call", params: { name: "ticket_get" } }, 400, -32600],
    [{ jsonrpc: "2.0", id: 1.5, method: "tools/call", params: { name: "ticket_get" } }, 400, -32600],
    [{ jsonrpc: "2.0", id: 1, method: "tools/call", params: ["ticket_get"] }, 400, -32600],
    [{ jsonrpc: "2.0", id: 1 }, 400, -32600],
    ["null", 400, -32600],
    [rpc("tools/call", { name: "ticket_get", arguments: {}, ticket: "TCK-9" }), 200, -32602],
    [rpc("tools/call"), 200, -32602],
  ];
  for (const [body, status, code] of cases) {
    const res = await handle(post(body));
    assert.equal(res.status, status, JSON.stringify(body));
    assert.equal(json(res).error.code, code, JSON.stringify(body));
  }
  assert.equal(pipeline.calls.length, 0);
});

// --- HTTP and session checks ---

test("[SEC-01] requests without a valid session token get 401 and never reach the pipeline", async () => {
  const { handle, pipeline } = setup();
  for (const authorization of [undefined, "", "Bearer", "Basic abc", `Bearer vat_${"A".repeat(43)}`, `Bearer ${EXPIRED_TOKEN}`, `bearer ${"vst_" + "A".repeat(43)}`]) {
    for (const body of [rpc("tools/list"), callTool("ticket_get", {}), rpc("initialize", {})]) {
      const res = await handle(post(body, { authorization }));
      assert.equal(res.status, 401, `${authorization} ${body.method}`);
      assert.equal(res.body, "");
    }
  }
  assert.equal(pipeline.calls.length, 0);
});

test("HTTP checks: path, method, Origin, content type, size and protocol version header", async () => {
  const { handle, pipeline } = setup();
  const base = post(rpc("tools/list"));
  assert.equal((await handle({ ...base, path: "/mcp/x" })).status, 404);
  const get = await handle({ ...base, method: "GET" });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, "POST");
  assert.equal((await handle({ ...base, method: "DELETE" })).status, 405);
  assert.equal((await handle(post(rpc("tools/list"), { origin: "https://evil.example" }))).status, 403);
  assert.equal((await handle(post(rpc("tools/list"), { "content-type": "text/plain" }))).status, 415);
  assert.equal((await handle(post(rpc("tools/list"), { "content-type": "application/json; charset=utf-8" }))).status, 200);
  assert.equal((await handle(post(callTool("kb_search", { query: "x".repeat(70_000) })))).status, 413);
  assert.equal((await handle(post(rpc("tools/list"), { "mcp-protocol-version": "2024-01-01" }))).status, 400);
  assert.equal((await handle(post(rpc("tools/list"), { "mcp-protocol-version": "2025-06-18" }))).status, 200);
  assert.equal(pipeline.calls.length, 0);
});

test("[SEC-14] an exception in the session check returns 500 without details", async () => {
  const { handle, pipeline } = setup(undefined, { sessions: { isValid: async () => { throw new Error("db down: secret"); } } });
  const res = await handle(post(callTool("ticket_get", {})));
  assert.equal(res.status, 500);
  assert.ok(!res.body.includes("secret"));
  assert.equal(pipeline.calls.length, 0);
});

test("JSON-RPC ids are echoed as given, string or number", async () => {
  const { handle } = setup();
  assert.equal(json(await handle(post(rpc("ping", undefined, "abc")))).id, "abc");
  assert.equal(json(await handle(post(rpc("ping", undefined, 7)))).id, 7);
});
