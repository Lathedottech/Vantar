import { test } from "node:test";
import assert from "node:assert/strict";
import { handler } from "./handler.ts";

function captureLogs(fn: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  return fn().then(
    () => {
      console.log = original;
      return lines;
    },
    (err: unknown) => {
      console.log = original;
      throw err;
    },
  );
}

test("[B-010] request without a bearer token is rejected with 401", async () => {
  const res = await handler({ requestContext: { requestId: "r1", http: { path: "/mcp" } }, headers: {} });
  assert.equal(res.statusCode, 401);
  assert.equal(JSON.parse(res.body).error.code, "UNAUTHENTICATED");
});

test("[B-010] malformed authorization header is rejected with 401", async () => {
  const res = await handler({ headers: { authorization: "Basic abc" } });
  assert.equal(res.statusCode, 401);
});

test("[B-010] bearer token reaches the stub and gets 501, not an allow", async () => {
  const res = await handler({ headers: { authorization: "Bearer abcdefghijklmnop1234" } });
  assert.equal(res.statusCode, 501);
  assert.equal(JSON.parse(res.body).error.code, "NOT_IMPLEMENTED");
});

test("[B-010] logs contain decision facts and never the token", async () => {
  const token = "Bearer SECRET-TOKEN-VALUE-1234567890";
  const lines = await captureLogs(() =>
    handler({ requestContext: { requestId: "r2", http: { path: "/agent/x" } }, headers: { authorization: token } }),
  );
  assert.equal(lines.length, 1);
  assert.ok(lines[0]!.includes('"statusCode":501'));
  assert.ok(!lines[0]!.includes("SECRET-TOKEN-VALUE"));
});
