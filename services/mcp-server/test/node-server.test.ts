import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createMcpHttpServer } from "../src/node-server.ts";
import { VALID_TOKEN, callTool, rpc, setup } from "./helpers.ts";

/** Plays the message sequence of an MCP Streamable HTTP client over a real socket. */
test("an MCP client session over HTTP: initialize, initialized, tools/list, tools/call", async (t) => {
  const { handle, pipeline } = setup();
  const server = createMcpHttpServer(handle);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${VALID_TOKEN}` };
  const send = (body: unknown, extra: Record<string, string> = {}) =>
    fetch(url, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });

  const init = await send(rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test-client", version: "1.0.0" } }, 1));
  assert.equal(init.status, 200);
  assert.equal(init.headers.get("content-type"), "application/json");
  const version = (await init.json()).result.protocolVersion;
  const session = { "mcp-protocol-version": version };

  assert.equal((await send({ jsonrpc: "2.0", method: "notifications/initialized" }, session)).status, 202);

  const list = await (await send(rpc("tools/list", {}, 2), session)).json();
  assert.equal(list.result.tools.length, 8);

  const call = await (await send(callTool("kb_search", { query: "MFA new phone", topK: 3 }, 3), session)).json();
  assert.equal(call.id, 3);
  assert.equal(call.result.structuredContent.state, "COMPLETED");
  assert.equal(pipeline.calls.length, 1);
});

test("the HTTP transport refuses an oversized body while streaming it", async (t) => {
  const { handle, pipeline } = setup();
  const server = createMcpHttpServer(handle, 1024);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${VALID_TOKEN}` },
    body: JSON.stringify(callTool("kb_search", { query: "x".repeat(5000) })),
  });
  assert.equal(res.status, 413);
  assert.equal(pipeline.calls.length, 0);
});
