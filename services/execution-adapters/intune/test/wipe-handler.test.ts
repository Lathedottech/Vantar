import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryUsedGrantStore, hmacTestSigner, issueGrant, paramsDigest } from "../../../../packages/grants/src/index.ts";
import type { Grant } from "../../../../packages/grants/src/index.ts";
import { InMemoryAttemptStore, createWipeHandler } from "../src/index.ts";
import type {
  AdapterResponse,
  AttemptRecord,
  AttemptStore,
  WipeDevice,
  WipeExecutor,
  WipeExecutorCall,
  WipeExecutorResult,
  WipeHandlerConfig,
} from "../src/index.ts";

const T0 = Date.UTC(2025, 5, 1, 9, 0, 0);
const TENANT = "FAKE-tenant-0001";
const OWNER = "FAKE-owner-alex";
const DEVICE = "FAKE-md-0001";
const POLICY_VERSION = "FAKE-policy-1";
const KEY = new Uint8Array(32).fill(7);
const signer = hmacTestSigner(KEY, "FAKE-key-1");
const SECRET_MARKERS = ["FAKE-secret", "Bearer", "privateKey", "token"];

const GOOD_DEVICE: WipeDevice = { managedDeviceId: DEVICE, ownerObjectId: OWNER, tenantId: TENANT, isTestDevice: true };
const POLICY = { keepEnrollmentData: false, keepUserData: false, useProtectedWipe: true };

interface Spies {
  fetchCalls: number;
  executorCalls: WipeExecutorCall[];
}

const spies: Spies = { fetchCalls: 0, executorCalls: [] };
const realFetch = globalThis.fetch;
globalThis.fetch = (() => {
  spies.fetchCalls += 1;
  return Promise.reject(new Error("FAKE fetch must not be called"));
}) as typeof fetch;
process.on("exit", () => {
  globalThis.fetch = realFetch;
});

const spyExecutor: WipeExecutor = {
  wipe(call) {
    spies.executorCalls.push(call);
    return Promise.reject(new Error("executor must not be called"));
  },
};

let clockMs = T0;
const clock = { now: () => clockMs };

interface Setup {
  config?: Partial<WipeHandlerConfig>;
  device?: WipeDevice | undefined;
  owner?: string | undefined;
  attempts?: AttemptStore;
  usedGrantStore?: InMemoryUsedGrantStore;
  executor?: WipeExecutor;
}

function build(s: Setup = {}) {
  spies.fetchCalls = 0;
  spies.executorCalls = [];
  clockMs = T0;
  const device = "device" in s ? s.device : GOOD_DEVICE;
  const attempts = s.attempts ?? new InMemoryAttemptStore();
  const used = s.usedGrantStore ?? new InMemoryUsedGrantStore();
  const handler = createWipeHandler({
    config: { tenantId: TENANT, wipePolicy: POLICY, expectedPolicyVersion: POLICY_VERSION, ...s.config },
    signer,
    usedGrantStore: used,
    clock,
    registry: { get: (id) => (device !== undefined && device.managedDeviceId === id ? device : undefined) },
    ticketOwner: () => ("owner" in s ? s.owner : OWNER),
    attempts,
    executor: s.executor ?? spyExecutor,
  });
  return { handler, attempts, used };
}

interface ReqOpts {
  requestId?: string;
  operation?: string;
  targetId?: string;
  params?: Record<string, unknown>;
  grantParams?: unknown;
  grantTarget?: string;
  policyVersion?: string;
  approvalId?: string | null;
  signWith?: ReturnType<typeof hmacTestSigner>;
  ttl?: number;
}

async function makeRequest(o: ReqOpts = {}) {
  const requestId = o.requestId ?? "req-FAKE-1";
  const params = o.params ?? { managedDeviceId: DEVICE, reason: "FAKE reason" };
  const grant: Grant = await issueGrant(
    {
      requestId,
      operation: "intune.device.wipe",
      target: { type: "device", id: o.grantTarget ?? o.targetId ?? DEVICE },
      paramsDigest: paramsDigest(o.grantParams ?? params),
      ...(o.approvalId === null ? {} : { approvalId: o.approvalId ?? "apr-FAKE-1" }),
      policyVersion: o.policyVersion ?? POLICY_VERSION,
    },
    o.signWith ?? signer,
    clock,
    o.ttl ?? 60,
  );
  return {
    requestId,
    operation: o.operation ?? "intune.device.wipe",
    target: { type: "device", id: o.targetId ?? DEVICE },
    params,
    grant,
    context: { agentId: "FAKE-agent", sessionId: "FAKE-ses-1", taskId: "FAKE-task-1", policyVersion: POLICY_VERSION },
  };
}

function assertNoSideEffects(attempts: AttemptStore) {
  assert.equal(spies.fetchCalls, 0, "no fetch");
  assert.equal(spies.executorCalls.length, 0, "no executor call");
  assert.equal((attempts as InMemoryAttemptStore).size, 0, "no attempt record");
}

function assertClean(res: AdapterResponse) {
  const text = JSON.stringify(res);
  for (const m of SECRET_MARKERS) assert.ok(!text.includes(m), `output leaks ${m}`);
  assert.ok(!text.includes("FAKE reason"), "reason value must not be echoed");
}

function assertRefused(res: AdapterResponse, code: string, token?: string) {
  assert.equal(res.mode, "dry-run");
  assert.equal(res.errorCode, code);
  assert.ok(res.status === "DENIED" || res.status === "ERROR");
  if (token !== undefined) assert.equal(res.data?.["refusal"], token);
  assert.match(res.executedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assertClean(res);
}

test("happy path: dry-run is the default and makes no Graph call", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest();
  const res = await handler.handle(req);
  assert.equal(res.status, "OK");
  assert.equal(res.mode, "dry-run");
  assert.equal(res.requestId, "req-FAKE-1");
  assert.equal(res.upstream, undefined);
  assert.equal(res.data?.["simulated"], true);
  assert.deepEqual(res.data?.["plannedAction"], {
    operation: "intune.device.wipe",
    managedDeviceId: DEVICE,
    parameters: POLICY,
  });
  assert.equal(spies.fetchCalls, 0);
  assert.equal(spies.executorCalls.length, 0);
  const store = attempts as InMemoryAttemptStore;
  assert.equal(store.get(req.grant.claims.grantId)?.mode, "dry-run");
  assert.equal(store.outcomeOf(req.grant.claims.grantId), "DRY_RUN_COMPLETED");
  assertClean(res);
});

test("response has only contract fields", async () => {
  const { handler } = build();
  const res = await handler.handle(await makeRequest());
  const allowed = ["requestId", "status", "executedAt", "mode", "errorCode", "retryAfterSeconds", "upstream", "data"];
  for (const k of Object.keys(res)) assert.ok(allowed.includes(k), k);
});

test("no grant, malformed and non-object requests are refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest();
  const { grant: _g, ...noGrant } = req;
  assertRefused(await handler.handle(noGrant), "GRANT_INVALID", "GRANT_REJECTED");
  assertRefused(await handler.handle({ ...req, grant: "FAKE" }), "GRANT_INVALID", "GRANT_REJECTED");
  assertRefused(await handler.handle(null), "GRANT_INVALID", "MALFORMED_REQUEST");
  assertRefused(await handler.handle("x"), "GRANT_INVALID", "MALFORMED_REQUEST");
  assertRefused(await handler.handle({ ...req, params: "x" }), "GRANT_INVALID", "MALFORMED_REQUEST");
  assertNoSideEffects(attempts);
});

test("forged grant is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest();
  const forged = { ...req, grant: { ...req.grant, claims: { ...req.grant.claims, nonce: "AAAA" } } };
  assertRefused(await handler.handle(forged), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(attempts);
});

test("wrong key id (grant signed with another key) is refused", async () => {
  const { handler, attempts } = build();
  const other = hmacTestSigner(new Uint8Array(32).fill(1), "FAKE-key-2");
  const req = await makeRequest({ signWith: other });
  assertRefused(await handler.handle(req), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(attempts);
});

test("expired grant is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest({ ttl: 5 });
  clockMs = T0 + 60_000;
  assertRefused(await handler.handle(req), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(attempts);
});

test("replayed grant is refused and does not add a second attempt", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest();
  assert.equal((await handler.handle(req)).status, "OK");
  const again = await handler.handle(req);
  assertRefused(again, "GRANT_INVALID", "GRANT_REJECTED");
  assert.equal((attempts as InMemoryAttemptStore).size, 1);
  assert.equal(spies.fetchCalls, 0);
  assert.equal(spies.executorCalls.length, 0);
});

test("attempt store enforces single use even with a fresh used-grant store", async () => {
  const attempts = new InMemoryAttemptStore();
  const first = build({ attempts });
  const req = await makeRequest();
  assert.equal((await first.handler.handle(req)).status, "OK");
  const second = build({ attempts });
  const res = await second.handler.handle(req);
  assertRefused(res, "GRANT_INVALID", "ALREADY_ATTEMPTED");
  assert.equal(attempts.size, 1);
});

test("grant for another target is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest({ grantTarget: "FAKE-md-other" });
  assertRefused(await handler.handle(req), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(attempts);
});

test("grant with a different params digest is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest({ grantParams: { managedDeviceId: DEVICE, reason: "FAKE other" } });
  assertRefused(await handler.handle(req), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(attempts);
});

test("grant without approval or with a different policy version is refused", async () => {
  const a = build();
  assertRefused(await a.handler.handle(await makeRequest({ approvalId: null })), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(a.attempts);
  const b = build();
  assertRefused(await b.handler.handle(await makeRequest({ policyVersion: "FAKE-policy-2" })), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(b.attempts);
});

test("grant for another request id is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest();
  assertRefused(await handler.handle({ ...req, requestId: "req-FAKE-2" }), "GRANT_INVALID", "GRANT_REJECTED");
  assertNoSideEffects(attempts);
});

test("operation other than wipe is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest({ operation: "intune.device.get" });
  assertRefused(await handler.handle(req), "OPERATION_NOT_ALLOWED");
  assertNoSideEffects(attempts);
});

test("non-device target type is refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest();
  assertRefused(await handler.handle({ ...req, target: { type: "user", id: DEVICE } }), "TARGET_MISMATCH");
  assertNoSideEffects(attempts);
});

test("params naming a different device than the target are refused", async () => {
  const { handler, attempts } = build();
  const req = await makeRequest({ params: { managedDeviceId: "FAKE-md-other", reason: "FAKE reason" } });
  assertRefused(await handler.handle(req), "TARGET_MISMATCH", "TARGET_PARAM_MISMATCH");
  assertNoSideEffects(attempts);
});

test("device outside the registry is refused before any Graph call", async () => {
  const { handler, attempts } = build({ device: undefined });
  assertRefused(await handler.handle(await makeRequest()), "TARGET_NOT_FOUND", "DEVICE_NOT_IN_REGISTRY");
  assertNoSideEffects(attempts);
});

test("owner mismatch and unknown owner are refused", async () => {
  const a = build({ owner: "FAKE-owner-megan" });
  assertRefused(await a.handler.handle(await makeRequest()), "PRECONDITION_FAILED", "OWNER_MISMATCH");
  assertNoSideEffects(a.attempts);
  const b = build({ owner: undefined });
  assertRefused(await b.handler.handle(await makeRequest()), "PRECONDITION_FAILED", "OWNER_MISMATCH");
  assertNoSideEffects(b.attempts);
});

test("tenant mismatch and missing device tenant are refused", async () => {
  const a = build({ device: { ...GOOD_DEVICE, tenantId: "FAKE-tenant-other" } });
  assertRefused(await a.handler.handle(await makeRequest()), "PRECONDITION_FAILED", "TENANT_MISMATCH");
  assertNoSideEffects(a.attempts);
  const { tenantId: _t, ...noTenant } = GOOD_DEVICE;
  const b = build({ device: noTenant });
  assertRefused(await b.handler.handle(await makeRequest()), "PRECONDITION_FAILED", "TENANT_MISMATCH");
  assertNoSideEffects(b.attempts);
});

test("non-test device is refused in dry-run", async () => {
  for (const flag of [false, undefined]) {
    const { isTestDevice: _f, ...rest } = GOOD_DEVICE;
    const device = flag === undefined ? rest : { ...rest, isTestDevice: flag };
    const { handler, attempts } = build({ device });
    assertRefused(await handler.handle(await makeRequest()), "PRECONDITION_FAILED", "NOT_TEST_DEVICE");
    assertNoSideEffects(attempts);
  }
});

test("caller-supplied wipe parameters are rejected", async () => {
  for (const extra of [{ keepUserData: true }, { keepEnrollmentData: true }, { useProtectedWipe: false }, { macOsUnlockCode: "FAKE" }]) {
    const { handler, attempts } = build();
    const req = await makeRequest({ params: { managedDeviceId: DEVICE, reason: "FAKE reason", ...extra } });
    assertRefused(await handler.handle(req), "PRECONDITION_FAILED", "PARAMS_NOT_POLICY_FIXED");
    assertNoSideEffects(attempts);
  }
});

test("missing or oversized reason is rejected", async () => {
  for (const params of [{ managedDeviceId: DEVICE }, { managedDeviceId: DEVICE, reason: "" }, { managedDeviceId: DEVICE, reason: "x".repeat(201) }]) {
    const { handler, attempts } = build();
    assertRefused(await handler.handle(await makeRequest({ params })), "PRECONDITION_FAILED", "PARAMS_NOT_POLICY_FIXED");
    assertNoSideEffects(attempts);
  }
});

test("attempt is recorded before the result is produced", async () => {
  const events: string[] = [];
  const inner = new InMemoryAttemptStore();
  const attempts: AttemptStore = {
    async begin(r: AttemptRecord) {
      events.push("begin");
      return inner.begin(r);
    },
    async finish(id, outcome) {
      events.push("finish");
      return inner.finish(id, outcome);
    },
  };
  const { handler } = build({ attempts });
  const res = await handler.handle(await makeRequest());
  events.push("result");
  assert.equal(res.status, "OK");
  assert.deepEqual(events, ["begin", "finish", "result"]);
});

test("attempt store failure stops the action (fail closed)", async () => {
  const attempts: AttemptStore = {
    begin: () => Promise.reject(new Error("FAKE store down")),
    finish: () => Promise.resolve(),
  };
  const { handler } = build({ attempts });
  const res = await handler.handle(await makeRequest());
  assertRefused(res, "INTERNAL", "INTERNAL");
  assert.equal(spies.fetchCalls, 0);
  assert.equal(spies.executorCalls.length, 0);
});

test("registry failure is refused, never thrown", async () => {
  const attempts = new InMemoryAttemptStore();
  const handler = createWipeHandler({
    config: { tenantId: TENANT, wipePolicy: POLICY },
    signer,
    usedGrantStore: new InMemoryUsedGrantStore(),
    clock,
    registry: { get: () => { throw new Error("FAKE registry down"); } },
    ticketOwner: () => OWNER,
    attempts,
  });
  const res = await handler.handle(await makeRequest());
  assertRefused(res, "INTERNAL", "INTERNAL");
  assert.equal(attempts.size, 0);
});

test("live requested but not enabled is refused with a clear error", async () => {
  for (const config of [{ mode: "live" as const }, { mode: "live" as const, liveEnabled: false }]) {
    const { handler, attempts } = build({ config });
    const req = await makeRequest();
    assertRefused(await handler.handle(req), "PRECONDITION_FAILED", "LIVE_NOT_ENABLED");
    assertNoSideEffects(attempts);
  }
});

test("liveEnabled alone does not leave dry-run", async () => {
  const { handler } = build({ config: { liveEnabled: true } });
  const res = await handler.handle(await makeRequest());
  assert.equal(res.mode, "dry-run");
  assert.equal(res.status, "OK");
  assert.equal(spies.executorCalls.length, 0);
});

test("a request cannot select live mode", async () => {
  const { handler } = build();
  const req = { ...(await makeRequest()), mode: "live", liveEnabled: true };
  const res = await handler.handle(req);
  assert.equal(res.mode, "dry-run");
  assert.equal(spies.executorCalls.length, 0);
});

test("invalid configuration is refused without consuming the grant", async () => {
  const used = new InMemoryUsedGrantStore();
  const bad = build({ usedGrantStore: used, config: { mode: "bogus" as unknown as "live" } });
  const req = await makeRequest();
  assertRefused(await bad.handler.handle(req), "INTERNAL", "CONFIG_INVALID");
  assert.equal(await used.markUsed(req.grant.claims.grantId, 0), true, "grant still unused");
  const noPolicy = build({ config: { wipePolicy: { keepUserData: true } as unknown as typeof POLICY } });
  assertRefused(await noPolicy.handler.handle(await makeRequest()), "INTERNAL", "CONFIG_INVALID");
});

test("default executor throws NotImplemented and is reported without a wipe", async () => {
  // liveEnabled forced for this test only, with the shipped placeholder executor.
  const { notImplementedWipeExecutor } = await import("../src/index.ts");
  const { handler, attempts } = build({ config: { mode: "live", liveEnabled: true }, executor: notImplementedWipeExecutor });
  const req = await makeRequest();
  const res = await handler.handle(req);
  assertRefused({ ...res, mode: "dry-run" }, "INTERNAL", "LIVE_NOT_IMPLEMENTED");
  assert.equal((attempts as InMemoryAttemptStore).outcomeOf(req.grant.claims.grantId), "LIVE_FAILED");
});

// TEST-ONLY: liveEnabled is forced here with a fake executor to prove timeout handling (A-030 item 6).
// This is the only test in this file that calls an executor. Nothing ships with liveEnabled true.
test("[TEST-ONLY live] executor timeout gives TIMEOUT_OUTCOME_UNKNOWN and is never resent", async () => {
  const calls: WipeExecutorCall[] = [];
  const attempts = new InMemoryAttemptStore();
  const events: string[] = [];
  const fake: WipeExecutor = {
    wipe(call): Promise<WipeExecutorResult> {
      events.push(`executor:attempt-recorded=${attempts.get(call.idempotencyKey) !== undefined}`);
      calls.push(call);
      return Promise.resolve({ kind: "timeout" });
    },
  };
  const { handler } = build({ config: { mode: "live", liveEnabled: true }, executor: fake, attempts });
  const req = await makeRequest();
  const res = await handler.handle(req);
  assert.equal(res.status, "ERROR");
  assert.equal(res.errorCode, "TIMEOUT_OUTCOME_UNKNOWN");
  assert.equal(res.mode, "live");
  assert.equal(calls.length, 1);
  assert.deepEqual(events, ["executor:attempt-recorded=true"]);
  assert.deepEqual(calls[0]?.parameters, POLICY);
  assert.equal(attempts.outcomeOf(req.grant.claims.grantId), "LIVE_OUTCOME_UNKNOWN");
  // Replaying the same request must not resend.
  const again = await handler.handle(req);
  assert.equal(again.status, "DENIED");
  assert.equal(calls.length, 1);
  // A fresh grant and request id for the same device is a new, separately authorized attempt, not a retry of this one.
  assertClean(res);
});

test("[TEST-ONLY live] a thrown executor error is an unknown outcome and is not resent", async () => {
  let n = 0;
  const fake: WipeExecutor = {
    wipe() {
      n += 1;
      return Promise.reject(new Error("FAKE socket reset"));
    },
  };
  const { handler } = build({ config: { mode: "live", liveEnabled: true }, executor: fake });
  const res = await handler.handle(await makeRequest());
  assert.equal(res.errorCode, "TIMEOUT_OUTCOME_UNKNOWN");
  assert.equal(n, 1);
});

test("live without any executor is refused even when enabled", async () => {
  const handler = createWipeHandler({
    config: { tenantId: TENANT, wipePolicy: POLICY, mode: "live", liveEnabled: true },
    signer,
    usedGrantStore: new InMemoryUsedGrantStore(),
    clock,
    registry: { get: () => GOOD_DEVICE },
    ticketOwner: () => OWNER,
    attempts: new InMemoryAttemptStore(),
  });
  const res = await handler.handle(await makeRequest());
  assert.equal(res.errorCode, "INTERNAL");
  assert.equal(res.data?.["refusal"], "NO_EXECUTOR");
});
