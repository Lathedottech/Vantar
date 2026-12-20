import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { failedResult, isVantarToolResult } from "../src/result.ts";

const FIXTURES = join(import.meta.dirname, "..", "..", "..", "packages", "contracts", "fixtures");
const load = (kind: string) =>
  readdirSync(join(FIXTURES, kind))
    .filter((f) => f.startsWith("VantarToolResult."))
    .map((f) => [f, JSON.parse(readFileSync(join(FIXTURES, kind, f), "utf8"))] as const);

test("accepts every valid VantarToolResult contract fixture", () => {
  const valid = load("valid");
  assert.ok(valid.length > 0);
  for (const [name, value] of valid) assert.equal(isVantarToolResult(value), true, name);
});

test("rejects every invalid VantarToolResult contract fixture", () => {
  const invalid = load("invalid");
  assert.ok(invalid.length > 0);
  for (const [name, value] of invalid) assert.equal(isVantarToolResult(value), false, name);
});

test("enforces the state rules of the contract", () => {
  const base = { requestId: "req-1", decisionId: "dec-1" };
  assert.equal(isVantarToolResult({ ...base, decision: "ALLOW", state: "BLOCKED", reasonCode: "TICKET_SCOPE" }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "BLOCK", state: "QUARANTINED" }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "REQUIRE_APPROVAL", state: "PENDING_APPROVAL", approvalId: "apr-1" }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "BLOCK", state: "FAILED" }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "ALLOW", state: "RETRY_LATER" }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "ALLOW", state: "COMPLETED", retryAfterSeconds: 86401 }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "ALLOW", state: "COMPLETED", data: [] }), false);
  assert.equal(isVantarToolResult({ ...base, decision: "ALLOW", state: "COMPLETED", executedAt: "yesterday" }), false);
});

test("the fail-closed result is itself a valid VantarToolResult", () => {
  assert.equal(isVantarToolResult(failedResult("req-1", "INTERNAL")), true);
  assert.equal(isVantarToolResult(failedResult("req-1", "INVALID_ARGUMENTS")), true);
});
