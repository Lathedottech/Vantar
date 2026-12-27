import assert from "node:assert/strict";
import { connect, type AddressInfo } from "node:net";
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

/** Sends request headers and part of a body over a raw socket, then resets the connection. */
function abortMidBody(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n" +
          `Authorization: Bearer ${VALID_TOKEN}\r\nContent-Length: 1000\r\n\r\n{"jsonrpc":"2.0",`,
        () => setTimeout(() => {
          socket.resetAndDestroy();
          resolve();
        }, 20),
      );
    });
    socket.on("error", reject);
  });
}

test("a client that aborts mid-body does not stop the server, and it keeps serving", async (t) => {
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => rejections.push(reason);
  process.on("unhandledRejection", onRejection);
  t.after(() => process.off("unhandledRejection", onRejection));

  const { handle, pipeline } = setup();
  const server = createMcpHttpServer(handle);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const port = (server.address() as AddressInfo).port;

  await abortMidBody(port);
  await abortMidBody(port);
  await new Promise((r) => setTimeout(r, 50));

  assert.deepEqual(rejections, []);
  assert.equal(pipeline.calls.length, 0);
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${VALID_TOKEN}` },
    body: JSON.stringify(rpc("ping", {}, 1)),
  });
  assert.equal(res.status, 200);
});

test("a handler failure becomes a 500 instead of an unhandled rejection", async (t) => {
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => rejections.push(reason);
  process.on("unhandledRejection", onRejection);
  t.after(() => process.off("unhandledRejection", onRejection));

  const server = createMcpHttpServer(async () => {
    throw new Error("boom");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, { method: "POST", body: "{}" });
  assert.equal(res.status, 500);
  assert.equal(await res.text(), "");
  assert.deepEqual(rejections, []);
});
