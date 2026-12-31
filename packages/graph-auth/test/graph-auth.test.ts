import assert from "node:assert/strict";
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { InMemoryUsedGrantStore, hmacTestSigner, issueGrant, paramsDigest } from "../../grants/src/index.ts";
import type { ExpectedBinding, Grant, OperationId } from "../../grants/src/index.ts";
import { createGraphClient, graphAuthConfigFromEnv } from "../src/index.ts";
import type { GraphClientOptions, LogEvent } from "../src/index.ts";

const TENANT = "FAKE-tenant-0001";
const CLIENT = "FAKE-client-0001";
const T0 = Date.UTC(2025, 5, 1, 9, 0, 0);
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PRIVATE_PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const FAKE_DER = Buffer.from("FAKE-certificate-der-bytes");
const CERT_PEM = `-----BEGIN CERTIFICATE-----\n${FAKE_DER.toString("base64")}\n-----END CERTIFICATE-----`;
const THUMB = createHash("sha256").update(FAKE_DER).digest("base64url");
const signer = hmacTestSigner(new Uint8Array(32).fill(9), "FAKE-key");
const PARAMS = { select: "id" };
const OP: OperationId = "entra.user.get";
const binding: ExpectedBinding = {
  requestId: "req-FAKE-1",
  operation: OP,
  target: { type: "user", id: "FAKE-user-1" },
  paramsDigest: paramsDigest(PARAMS),
};
const GRAPH = "https://graph.test.invalid";
const AUTH = "https://login.test.invalid";
const ENDPOINTS = { graphBaseUrl: GRAPH, authorityBaseUrl: AUTH, scope: `${GRAPH}/.default` };
const PATH = "/v1.0/users/FAKE-user-1?$select=id";

function jwt(payload: object): string {
  const e = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${e({ alg: "none" })}.${e(payload)}.${Buffer.from("FAKE-sig").toString("base64url")}`;
}

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
type Handler = (call: Call, n: number) => Response | Promise<Response>;

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function setup(over: Partial<GraphClientOptions> = {}, opts: { tid?: string; expiresIn?: number } = {}) {
  let now = T0;
  const clock = { now: () => now };
  const calls: Call[] = [];
  const tokenCalls: Call[] = [];
  const sleeps: number[] = [];
  const logs: LogEvent[] = [];
  let tokenN = 0;
  const issuedTokens: string[] = [];
  let graph: Handler = () => json(200, { id: "FAKE-user-1" });
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    const call: Call = {
      url,
      method: String(init.method),
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === "string" ? init.body : "",
    };
    if (url.includes("/oauth2/v2.0/token")) {
      tokenCalls.push(call);
      const tok = jwt({ tid: opts.tid ?? TENANT, n: ++tokenN });
      issuedTokens.push(tok);
      return json(200, { token_type: "Bearer", expires_in: opts.expiresIn ?? 3600, access_token: tok });
    }
    calls.push(call);
    return graph(call, calls.length);
  };
  const client = createGraphClient({
    tenantId: TENANT,
    clientId: CLIENT,
    credentials: { getCertificate: () => Promise.resolve({ privateKeyPem: PRIVATE_PEM, certificatePem: CERT_PEM, thumbprintSha256: THUMB }) },
    allowedOperations: [OP],
    endpoints: ENDPOINTS,
    signer,
    usedGrantStore: new InMemoryUsedGrantStore(),
    clock,
    fetch: fetchFn,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    log: (e) => logs.push(e),
    ...over,
  });
  async function grant(over2: Partial<Parameters<typeof issueGrant>[0]> = {}): Promise<Grant> {
    return issueGrant(
      { requestId: binding.requestId, operation: OP, target: binding.target, paramsDigest: paramsDigest(PARAMS), policyVersion: "FAKE-pol-1", ...over2 },
      signer,
      clock,
      30,
    );
  }
  return {
    client, calls, tokenCalls, sleeps, logs, issuedTokens, grant,
    setGraph: (h: Handler) => { graph = h; },
    advance: (ms: number) => { now += ms; },
    get: async (g?: Grant) => client.get(PATH, { grant: g ?? (await grant()), binding }),
  };
}

test("happy path: signed assertion, bearer call, no secrets leak", async () => {
  const t = setup();
  const r = await t.get();
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data, { id: "FAKE-user-1" });
  const form = new URLSearchParams(t.tokenCalls[0]!.body);
  assert.equal(form.get("grant_type"), "client_credentials");
  assert.equal(form.get("scope"), `${GRAPH}/.default`);
  assert.equal(form.get("client_assertion_type"), "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
  const a = form.get("client_assertion")!;
  const [h, p, s] = a.split(".") as [string, string, string];
  const header = JSON.parse(Buffer.from(h, "base64url").toString());
  const pay = JSON.parse(Buffer.from(p, "base64url").toString());
  assert.equal(header.alg, "RS256");
  assert.equal(header["x5t#S256"], THUMB);
  assert.equal(header.x5t, createHash("sha1").update(FAKE_DER).digest("base64url"));
  assert.equal(pay.aud, `${AUTH}/${TENANT}/oauth2/v2.0/token`);
  assert.equal(pay.iss, CLIENT);
  assert.equal(pay.sub, CLIENT);
  assert.ok(pay.exp - pay.iat <= 600 && pay.exp > pay.iat);
  assert.ok(typeof pay.jti === "string" && pay.jti.length >= 16);
  const v = createVerify("RSA-SHA256").update(`${h}.${p}`);
  assert.equal(v.verify(publicKey, Buffer.from(s, "base64url")), true);
  assert.equal(t.calls[0]!.headers["authorization"], `Bearer ${t.issuedTokens[0]}`);
  assert.equal(t.calls[0]!.url, `${GRAPH}/v1.0/users/FAKE-user-1?$select=id`);
  const all = JSON.stringify([t.logs, r]);
  for (const secret of [t.issuedTokens[0]!, a, PRIVATE_PEM, "BEGIN PRIVATE KEY", "Bearer"]) assert.equal(all.includes(secret), false);
});

test("tid mismatch is rejected, nothing cached, no Graph call", async () => {
  const t = setup({}, { tid: "FAKE-other-tenant" });
  const r = await t.get();
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.reason, "TENANT_MISMATCH");
  assert.equal(t.calls.length, 0);
  await t.get();
  assert.equal(t.tokenCalls.length, 2);
  assert.equal(JSON.stringify([t.logs, r]).includes(t.issuedTokens[0]!), false);
});

test("token is cached, then re-acquired 60 s before expiry", async () => {
  const t = setup({}, { expiresIn: 3600 });
  await t.get();
  await t.get();
  assert.equal(t.tokenCalls.length, 1);
  t.advance(3600_000 - 61_000);
  await t.get();
  assert.equal(t.tokenCalls.length, 1);
  t.advance(2_000);
  await t.get();
  assert.equal(t.tokenCalls.length, 2);
});

test("401 refreshes once and retries once", async () => {
  const t = setup();
  t.setGraph((_c, n) => (n === 1 ? json(401, {}) : json(200, { ok: 1 })));
  const r = await t.get();
  assert.equal(r.ok, true);
  assert.equal(t.tokenCalls.length, 2);
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1]!.headers["authorization"], `Bearer ${t.issuedTokens[1]}`);
});

test("second 401 fails with no further refresh", async () => {
  const t = setup();
  t.setGraph(() => json(401, {}));
  const r = await t.get();
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCode, "PERMISSION_MISSING");
  assert.equal(t.tokenCalls.length, 2);
  assert.equal(t.calls.length, 2);
});

test("429 waits for Retry-After seconds, then succeeds", async () => {
  const t = setup();
  t.setGraph((_c, n) => (n === 1 ? json(429, {}, { "retry-after": "7" }) : json(200, {})));
  const r = await t.get();
  assert.equal(r.ok, true);
  assert.deepEqual(t.sleeps, [7000]);
});

test("429 waits for Retry-After HTTP date", async () => {
  const t = setup();
  const date = new Date(T0 + 12_000).toUTCString();
  t.setGraph((_c, n) => (n === 1 ? json(429, {}, { "retry-after": date }) : json(200, {})));
  const r = await t.get();
  assert.equal(r.ok, true);
  assert.deepEqual(t.sleeps, [12000]);
});

test("429 with Retry-After above the cap is not waited for", async () => {
  const t = setup({ maxRetryAfterSeconds: 10 });
  t.setGraph(() => json(429, {}, { "retry-after": "300" }));
  const r = await t.get();
  assert.equal(t.sleeps.length, 0);
  assert.equal(t.calls.length, 1);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.errorCode, "THROTTLED");
    assert.equal(r.retryAfterSeconds, 300);
  }
});

test("429 retries are limited", async () => {
  const t = setup({ maxThrottleRetries: 2 });
  t.setGraph(() => json(429, {}, { "retry-after": "1" }));
  const r = await t.get();
  assert.equal(t.calls.length, 3);
  assert.equal(r.ok === false && r.errorCode, "THROTTLED");
});

test("403 is not retried and maps to PERMISSION_MISSING", async () => {
  const t = setup();
  t.setGraph(() => json(403, { error: { message: "FAKE-detail" } }));
  const r = await t.get();
  assert.equal(t.calls.length, 1);
  assert.equal(t.tokenCalls.length, 1);
  assert.equal(t.sleeps.length, 0);
  assert.equal(r.ok === false && r.errorCode, "PERMISSION_MISSING");
  assert.equal(JSON.stringify(r).includes("FAKE-detail"), false);
});

test("404 maps to TARGET_NOT_FOUND", async () => {
  const t = setup();
  t.setGraph(() => json(404, {}));
  const r = await t.get();
  assert.equal(r.ok === false && r.errorCode, "TARGET_NOT_FOUND");
});

test("5xx retries with backoff up to the limit", async () => {
  const t = setup({ maxServerRetries: 2, backoffBaseMs: 100 });
  t.setGraph(() => json(503, {}));
  const r = await t.get();
  assert.equal(t.calls.length, 3);
  assert.deepEqual(t.sleeps, [100, 200]);
  assert.equal(r.ok === false && r.errorCode, "UPSTREAM_UNAVAILABLE");
});

test("5xx then success", async () => {
  const t = setup();
  t.setGraph((_c, n) => (n === 1 ? json(502, {}) : json(200, { a: 1 })));
  assert.equal((await t.get()).ok, true);
});

test("timeout maps to TIMEOUT_OUTCOME_UNKNOWN", async () => {
  const t2 = setup({
    requestTimeoutMs: 20,
    maxServerRetries: 0,
    fetch: (url, init) =>
      url.includes("/oauth2/") ? Promise.resolve(json(200, { token_type: "Bearer", expires_in: 3600, access_token: jwt({ tid: TENANT }) }))
      : new Promise<Response>((_r, rej) => init.signal?.addEventListener("abort", () => rej(new Error("abort")))),
  });
  const r = await t2.get();
  assert.equal(r.ok === false && r.errorCode, "TIMEOUT_OUTCOME_UNKNOWN");
});

test("oversized response is refused", async () => {
  const t = setup({ maxResponseBytes: 50 });
  t.setGraph(() => new Response(JSON.stringify({ big: "x".repeat(500) }), { status: 200 }));
  const r = await t.get();
  assert.equal(r.ok === false && r.errorCode, "INVALID_RESPONSE");
});

test("redirects are not followed", async () => {
  const t = setup();
  t.setGraph(() => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }));
  const r = await t.get();
  assert.equal(r.ok === false && r.errorCode, "INVALID_RESPONSE");
  assert.equal(t.calls.length, 1);
});

test("grant refusals make zero network calls", async () => {
  const t = setup();
  const good = await t.grant();
  const forged: Grant = { claims: good.claims, signature: Buffer.alloc(32, 1).toString("base64url") };
  const tampered: Grant = { claims: { ...good.claims, target: { type: "user", id: "FAKE-user-2" } }, signature: good.signature };
  const wrongOp = await t.grant({ operation: "intune.device.list" });
  const wrongParams = await t.grant({ paramsDigest: paramsDigest({ select: "other" }) });
  const cases: [string, unknown][] = [["none", undefined], ["null", null], ["string", "grant"], ["forged", forged], ["tampered", tampered], ["wrongOp", wrongOp], ["wrongParams", wrongParams]];
  for (const [name, g] of cases) {
    const r = await t.client.get(PATH, { grant: g, binding });
    assert.equal(r.ok, false, name);
  }
  const wo = await t.client.get(PATH, { grant: wrongOp, binding });
  assert.equal(wo.ok === false && wo.errorCode, "OPERATION_NOT_ALLOWED"); // grant issued for another operation
  const exp = await t.grant();
  t.advance(60_000);
  const e = await t.client.get(PATH, { grant: exp, binding });
  assert.equal(e.ok === false && e.errorCode, "GRANT_INVALID");
  assert.equal(t.calls.length, 0);
  assert.equal(t.tokenCalls.length, 0);
});

test("binding operation outside the allow list is refused before verification", async () => {
  const t = setup();
  const r = await t.client.get(PATH, { grant: await t.grant({ operation: "intune.device.wipe" }), binding: { ...binding, operation: "intune.device.wipe" } });
  assert.equal(r.ok === false && r.errorCode, "OPERATION_NOT_ALLOWED");
  assert.equal(t.tokenCalls.length, 0);
});

test("a grant is single use", async () => {
  const t = setup();
  const g = await t.grant();
  assert.equal((await t.get(g)).ok, true);
  const again = await t.get(g);
  assert.equal(again.ok === false && again.errorCode, "GRANT_INVALID");
  assert.equal(t.calls.length, 1);
});

test("unsafe paths are refused with zero network calls", async () => {
  const t = setup();
  const bad = [
    "/v1.0/users/../me", "/v1.0/users/%2e%2e/me", "/v1.0/users/%252e%252e/me", "/v1.0/users//x", "/v1.0/users/%2F%2Fx",
    "/v1.0/users/..%5Cme", "https://evil.example/v1.0/users", "//evil.example/v1.0/users", "/beta/users", "v1.0/users",
    "/v1.0/users/x\r\nHost: evil", "/v1.0/users\\x", "/v1.0/@evil", "", "/v1.0/users/%",
  ];
  for (const p of bad) {
    const r = await t.client.get(p, { grant: await t.grant(), binding });
    assert.equal(r.ok, false, p);
  }
  assert.equal(t.calls.length, 0);
  assert.equal(t.tokenCalls.length, 0);
});

test("concurrent calls share one token request", async () => {
  const t = setup();
  const gs = await Promise.all([t.grant(), t.grant(), t.grant(), t.grant(), t.grant()]);
  const rs = await Promise.all(gs.map((g) => t.client.get(PATH, { grant: g, binding })));
  assert.ok(rs.every((r) => r.ok));
  assert.equal(t.tokenCalls.length, 1);
  assert.equal(t.calls.length, 5);
});

test("concurrent 401s share one refresh", async () => {
  const t = setup();
  t.setGraph((c) => (c.headers["authorization"]!.endsWith(t.issuedTokens[0]!) ? json(401, {}) : json(200, {})));
  const gs = await Promise.all([t.grant(), t.grant(), t.grant()]);
  const rs = await Promise.all(gs.map((g) => t.client.get(PATH, { grant: g, binding })));
  assert.ok(rs.every((r) => r.ok));
  assert.equal(t.tokenCalls.length, 2);
});

test("failures from token endpoint and credentials give generic errors", async () => {
  const secretish = "FAKE-SECRET-DETAIL";
  const t = setup({
    credentials: { getCertificate: () => Promise.reject(new Error(secretish + PRIVATE_PEM)) },
  });
  const r = await t.get();
  assert.equal(r.ok === false && r.errorCode, "INTERNAL");
  assert.equal(JSON.stringify([r, t.logs]).includes(secretish), false);
  const bad = setup({ credentials: { getCertificate: () => Promise.resolve({ privateKeyPem: "not a key", thumbprintSha256: THUMB }) } });
  const r2 = await bad.get();
  assert.equal(r2.ok === false && r2.reason, "SIGN_FAILED");
});

test("real HTTP mock server on loopback", async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url?.includes("/oauth2/v2.0/token")) {
        res.end(JSON.stringify({ token_type: "Bearer", expires_in: 3600, access_token: jwt({ tid: TENANT }) }));
      } else {
        res.end(JSON.stringify({ id: "FAKE-user-1" }));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}`;
    const t = setup({ fetch: undefined, endpoints: { graphBaseUrl: url, authorityBaseUrl: url, scope: "FAKE-scope" } });
    const r = await t.get();
    assert.equal(r.ok, true);
    assert.deepEqual(seen, [`POST /${TENANT}/oauth2/v2.0/token`, "GET /v1.0/users/FAKE-user-1?$select=id"]);
  } finally {
    server.close();
  }
});

test("non-https bases are refused except loopback", () => {
  const t = () => setup({ endpoints: { ...ENDPOINTS, graphBaseUrl: "http://graph.example" } });
  assert.throws(t);
});

test("config reads names and rejects non-ARN secret references", () => {
  const env = {
    VANTAR_TENANT_ID: TENANT,
    VANTAR_ENTRA_CLIENT_ID: CLIENT,
    VANTAR_ENTRA_SECRET_ARN: "arn:aws:secretsmanager:eu-central-1:123456789012:secret:vantar/dev/entra-reader/certificate-AbCdEf",
  };
  assert.equal(graphAuthConfigFromEnv(env, "ENTRA").clientId, CLIENT);
  assert.throws(() => graphAuthConfigFromEnv({ ...env, VANTAR_ENTRA_SECRET_ARN: "-----BEGIN PRIVATE KEY-----" }, "ENTRA"));
  assert.throws(() => graphAuthConfigFromEnv({ ...env, VANTAR_TENANT_ID: "" }, "ENTRA"));
});



