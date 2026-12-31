import assert from "node:assert/strict";
import { test } from "node:test";
import { refuse } from "./handler.ts";

// B-011: the placeholder adapter refuses everything with a contract-shaped response and echoes no input.

test("[B-011] the placeholder refuses every request", () => {
  for (const event of [{ requestId: "FAKE-req-1", operation: "intune.device.wipe", grant: {} }, {}, null, "x", 42]) {
    const r = refuse(event, Date.UTC(2026, 11, 15, 12, 0, 0, 123));
    assert.equal(r.status, "DENIED");
    assert.equal(r.errorCode, "OPERATION_NOT_ALLOWED");
    assert.equal(r.mode, "dry-run");
    assert.equal(r.executedAt, "2026-12-15T12:00:00Z");
  }
});

test("[B-011] the placeholder keeps only a valid request id and nothing else from the input", () => {
  assert.equal(refuse({ requestId: "FAKE-req-1" }, 0).requestId, "FAKE-req-1");
  assert.equal(refuse({ requestId: "<script>" }, 0).requestId, "unknown");
  const r = refuse({ requestId: "FAKE-req-1", params: { reason: "FAKE-secret-reason" } }, 0);
  assert.deepEqual(Object.keys(r).sort(), ["errorCode", "executedAt", "mode", "requestId", "status"]);
  assert.ok(!JSON.stringify(r).includes("FAKE-secret-reason"));
});
