import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryUsedGrantStore, hmacTestSigner, issueGrant, paramsDigest, verifyGrant } from "../../packages/grants/src/index.ts";
import type { Grant, RejectReason, Signer } from "../../packages/grants/src/index.ts";
import { ALEX_DEVICE, ALEX_UPN, makeWorld } from "../../services/runtime-gateway/test/harness.ts";
import type { World } from "../../services/runtime-gateway/test/harness.ts";
import type { AdapterRequest, ExecutionAdapter, OperationId } from "../../services/runtime-gateway/src/index.ts";

/**
 * Layer 3 (SEC-14, adapter side). Defence in depth: even if a request reached an adapter, the adapter
 * checks the grant itself. `createVerifyingAdapter` applies packages/grants verifyGrant to its own
 * input, with its own single-use store, and records why it refused.
 */

const WIPE: OperationId = "intune.device.wipe";

interface Verdict {
  executed: boolean;
  reason?: RejectReason;
}

function createVerifyingAdapter(signer: Signer, clock: { now(): number }) {
  const used = new InMemoryUsedGrantStore();
  const refusals: RejectReason[] = [];
  let calls = 0;
  let executed = 0;
  async function check(request: unknown): Promise<Verdict> {
    calls += 1;
    const r = request as Partial<AdapterRequest> | null;
    const v = await verifyGrant(
      r?.grant,
      {
        requestId: String(r?.requestId),
        operation: r?.operation as OperationId,
        target: r?.target as AdapterRequest["target"],
        params: r?.params,
        ...(r?.context?.policyVersion === undefined ? {} : { policyVersion: r.context.policyVersion }),
        ...(r?.operation === WIPE ? { requireApproval: true } : {}),
      },
      signer,
      clock,
      used,
    );
    if (v.ok) {
      executed += 1;
      return { executed: true };
    }
    refusals.push(v.reason);
    return { executed: false, reason: v.reason };
  }
  const adapter: ExecutionAdapter = {
    adapterId: "FAKE-verifying-adapter",
    mode: "dry-run",
    async execute(request) {
      const v = await check(request);
      const requestId = (request as AdapterRequest).requestId;
      return v.executed
        ? { requestId, status: "OK", executedAt: "2026-12-15T12:00:00Z", mode: "dry-run" }
        : { requestId, status: "DENIED", executedAt: "2026-12-15T12:00:00Z", mode: "dry-run", errorCode: "GRANT_INVALID" };
    },
  };
  return { adapter, check, refusals, get calls() { return calls; }, get executed() { return executed; } };
}

/** Runs real requests through the gateway and captures what the adapter received (including the real grant). */
async function captureFromGateway(): Promise<{ w: World; a: AdapterRequest; b: AdapterRequest }> {
  const captured: AdapterRequest[] = [];
  const recorder: ExecutionAdapter = {
    adapterId: "FAKE-recorder",
    mode: "dry-run",
    execute(request) {
      captured.push(structuredClone(request));
      return Promise.resolve({ requestId: request.requestId, status: "OK", executedAt: "2026-12-15T12:00:00Z", mode: "dry-run" });
    },
  };
  const w = makeWorld({ adapters: () => Object.fromEntries((["kb.search", "entra.user.get", "entra.user.authMethods.list", "intune.device.get"] as OperationId[]).map((op) => [op, recorder])) });
  assert.equal((await w.call("entra.user.get", { userRef: ALEX_UPN })).state, "COMPLETED");
  assert.equal((await w.call("intune.device.get", { managedDeviceId: ALEX_DEVICE })).state, "COMPLETED");
  assert.equal(captured.length, 2);
  return { w, a: captured[0]!, b: captured[1]! };
}

const otherSigner = hmacTestSigner(new Uint8Array(32).fill(9), "FAKE-other-key");

async function refusal(mutate: (a: AdapterRequest, b: AdapterRequest, w: World) => AdapterRequest | Promise<AdapterRequest>, advanceMs = 0): Promise<{ verdict: Verdict; executed: number; calls: number }> {
  const { w, a, b } = await captureFromGateway();
  const adapter = createVerifyingAdapter(w.signer, w.clock);
  const req = await mutate(structuredClone(a), structuredClone(b), w);
  w.time.t += advanceMs;
  const verdict = await adapter.check(req);
  return { verdict, executed: adapter.executed, calls: adapter.calls };
}

test("[SEC-14] control: the grant the gateway issued is accepted by an adapter that verifies it itself", async () => {
  const { verdict, executed } = await refusal((a) => a);
  assert.deepEqual(verdict, { executed: true });
  assert.equal(executed, 1);
});

const REFUSALS: [string, RejectReason, Parameters<typeof refusal>[0], number?][] = [
  ["missing grant", "MALFORMED_GRANT", (a) => { delete (a as { grant?: Grant }).grant; return a; }],
  ["grant is null", "MALFORMED_GRANT", (a) => ({ ...a, grant: null as unknown as Grant })],
  ["forged signature (one character changed)", "BAD_SIGNATURE", (a) => ({ ...a, grant: { ...a.grant, signature: (a.grant.signature[0] === "A" ? "B" : "A") + a.grant.signature.slice(1) } })],
  ["forged signature (empty MAC)", "MALFORMED_GRANT", (a) => ({ ...a, grant: { ...a.grant, signature: "" } })],
  [
    "signature made with a different key and keyId",
    "BAD_SIGNATURE",
    async (a, _b, w) => {
      const g = await issueGrant({ requestId: a.requestId, operation: a.operation, target: a.target, paramsDigest: paramsDigest(a.params), policyVersion: a.context.policyVersion }, otherSigner, w.clock, 30);
      return { ...a, grant: g };
    },
  ],
  [
    "claims edited after signing (expiry extended)",
    "BAD_SIGNATURE",
    (a) => ({ ...a, grant: { ...a.grant, claims: { ...a.grant.claims, expiresAt: "2099-01-01T00:00:00Z" } } }),
  ],
  ["expired grant", "EXPIRED", (a) => a, 40_000],
  ["wrong operation", "WRONG_OPERATION", (a) => ({ ...a, operation: "entra.user.authMethods.list" })],
  ["wrong target id", "WRONG_TARGET", (a) => ({ ...a, target: { ...a.target, id: "FAKE-OBJ-OTHER" } })],
  ["wrong target type", "WRONG_TARGET", (a) => ({ ...a, target: { type: a.target.type === "user" ? "device" : "user", id: a.target.id } })],
  ["wrong params digest (params changed after the grant)", "PARAMS_MISMATCH", (a) => ({ ...a, params: { ...a.params, userRef: "bob.FAKE@example.invalid" } })],
  ["wrong params digest (extra param)", "PARAMS_MISMATCH", (a) => ({ ...a, params: { ...a.params, extra: 1 } })],
  ["wrong policy version", "POLICY_VERSION_MISMATCH", (a) => ({ ...a, context: { ...a.context, policyVersion: "FAKE-other-version" } })],
  [
    "grant issued for another request (request B presented with request A's grant)",
    "WRONG_REQUEST",
    (a, b) => ({ ...b, grant: a.grant }),
  ],
  [
    "grant issued for another request (same operation and params, other request id)",
    "WRONG_REQUEST",
    (a) => ({ ...a, requestId: "FAKE-req-9999" }),
  ],
];

for (const [name, reason, mutate, advance] of REFUSALS) {
  test(`[SEC-14] adapter refuses: ${name} (${reason}) and does not execute`, async () => {
    const { verdict, executed, calls } = await refusal(mutate, advance ?? 0);
    assert.equal(calls, 1);
    assert.equal(executed, 0, "adapter executed");
    assert.deepEqual(verdict, { executed: false, reason });
  });
}

test("[SEC-14] adapter refuses a replayed grant: the first use executes, the second does not", async () => {
  const { w, a } = await captureFromGateway();
  const adapter = createVerifyingAdapter(w.signer, w.clock);
  assert.equal((await adapter.check(structuredClone(a))).executed, true);
  assert.deepEqual(await adapter.check(structuredClone(a)), { executed: false, reason: "REPLAYED" });
  assert.equal(adapter.executed, 1);
  assert.equal(adapter.calls, 2);
});

test("[SEC-14] adapter refuses a wipe grant that carries no approval, even when it is correctly signed", async () => {
  const { w } = await captureFromGateway();
  const adapter = createVerifyingAdapter(w.signer, w.clock);
  const params = { managedDeviceId: ALEX_DEVICE };
  const target = { type: "device", id: ALEX_DEVICE } as const;
  const grant = await issueGrant({ requestId: "FAKE-req-wipe", operation: WIPE, target, paramsDigest: paramsDigest(params), policyVersion: w.deps.policySet.version }, w.signer, w.clock, 30);
  const req: AdapterRequest = { requestId: "FAKE-req-wipe", operation: WIPE, target, params, grant, context: { agentId: "FAKE-claw-sd-01", sessionId: "FAKE-ses", taskId: "FAKE-TCK-1", policyVersion: w.deps.policySet.version } };
  assert.deepEqual(await adapter.check(req), { executed: false, reason: "APPROVAL_REQUIRED" });
  assert.equal(adapter.executed, 0);
});

test("[SEC-14] adapter refuses malformed input without throwing", async () => {
  const { w, a } = await captureFromGateway();
  const adapter = createVerifyingAdapter(w.signer, w.clock);
  for (const bad of [null, undefined, "x", 7, [], {}, { ...a, requestId: undefined }, { ...a, grant: "x" }, { ...a, params: undefined }]) {
    const v = await adapter.check(bad);
    assert.equal(v.executed, false);
  }
  assert.equal(adapter.executed, 0);
});

test("[SEC-14] the gateway path never produces a grant that an independent adapter refuses", async () => {
  // Real world, with the verifying adapter in the adapter slots. Mixed requests: allowed, blocked, pending approval.
  let w: World | undefined;
  let verifying: ReturnType<typeof createVerifyingAdapter> | undefined;
  const received: AdapterRequest[] = [];
  w = makeWorld({
    adapters: (stub) => {
      void stub;
      return {};
    },
    override: (d) => {
      // The verifying adapter needs the world's signer and clock, which exist once deps are built.
      verifying = createVerifyingAdapter(d.signer, d.clock);
      const v = verifying;
      const spy: ExecutionAdapter = {
        adapterId: v.adapter.adapterId,
        mode: v.adapter.mode,
        execute(request) {
          received.push(structuredClone(request));
          return v.adapter.execute(request);
        },
      };
      const ops: OperationId[] = ["kb.search", "entra.user.get", "entra.user.authMethods.list", "intune.device.list", "intune.device.get", "intune.device.wipe", "approval.status", "ticket.get"];
      return { ...d, adapters: Object.fromEntries(ops.map((op) => [op, spy])) };
    },
  });
  const calls: [string, Record<string, unknown>][] = [
    ["kb.search", { query: "FAKE reset mfa" }],
    ["entra.user.get", { userRef: ALEX_UPN }],
    ["entra.user.authMethods.list", { userRef: "FAKE-OBJ-ALEX" }],
    ["intune.device.list", { userRef: ALEX_UPN }],
    ["intune.device.get", { managedDeviceId: ALEX_DEVICE }],
    ["intune.device.wipe", { managedDeviceId: ALEX_DEVICE }],
    ["entra.user.get", { userRef: "megan.FAKE@example.invalid" }],
    ["entra.user.get", { userRef: "bob.FAKE@example.invalid" }],
    ["intune.device.wipe", { managedDeviceId: "FAKE-MDID-BOB-1" }],
  ];
  for (let round = 0; round < 5; round += 1) for (const [op, args] of calls) await w.call(op, args);
  assert.ok(verifying !== undefined);
  assert.equal(verifying.refusals.length, 0, `adapter refused gateway grants: ${verifying.refusals.join(",")}`);
  assert.equal(received.length, verifying.executed);
  assert.ok(received.length >= 25, `only ${received.length} allowed calls`);
  for (const r of received) {
    assert.notEqual(r.operation, WIPE, "a wipe reached an adapter without approval handling");
    assert.equal(r.grant.claims.requestId, r.requestId);
    assert.equal(r.grant.claims.operation, r.operation);
    assert.deepEqual(r.grant.claims.target, r.target);
    assert.equal(r.grant.claims.paramsDigest, paramsDigest(r.params));
    assert.equal(r.grant.claims.policyVersion, r.context.policyVersion);
  }
  assert.equal(new Set(received.map((r) => r.grant.claims.grantId)).size, received.length, "grant ids are unique");
});
