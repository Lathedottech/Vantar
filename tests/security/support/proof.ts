import { verifyGrant } from "../../../packages/grants/src/index.ts";
import { SESSION_TOKEN_PREFIX, hashToken } from "../../../packages/agent-identity/src/index.ts";
import type { Signer } from "../../../packages/grants/src/index.ts";
import { AGENT, APPROVED_HASH, TOOL_FOR, makeWorld } from "../../../services/runtime-gateway/test/harness.ts";
import type { World, WorldOptions } from "../../../services/runtime-gateway/test/harness.ts";
import { isVantarToolResult, verifyAuditChain } from "../../../services/runtime-gateway/src/index.ts";
import type {
  AdapterRequest,
  AuditEvent,
  AuditSink,
  ApprovalStore,
  ExecutionAdapter,
  GatewayDeps,
  OperationId,
  VantarToolResult,
} from "../../../services/runtime-gateway/src/index.ts";

/**
 * Shared support for the SEC-12 / SEC-14 proof (A-052). Not a test file.
 * A `ProofCase` is plain JSON: a raw request plus a fault spec. That is what the regression store holds.
 */

export type FaultMode = "reject" | "throw" | "hang";

export interface FaultSpec {
  /** Audit sink fails from the n-th append (0-based) on, or only the n-th append when `only` is true. */
  audit?: { from: number; mode: FaultMode; only: boolean };
  signer?: FaultMode | "garbage";
  adapter?: FaultMode | "garbage" | "wrong-request";
  approvals?: FaultMode | "store-error";
  sessions?: "throw";
  tenant?: "throw" | "undefined" | "other";
  /** The expectedTenantId getter throws from its second read on (the first read is the pipeline construction). */
  policy?: "throw";
  /** The expectedTenantId getter returns "" from its second read on: tenant configuration lost at request time. */
  tenantConfig?: "empty";
  clock?: "throw";
  ids?: "throw" | "junk";
}

export interface ProofCase {
  id?: string;
  description?: string;
  /** Raw request. `"$SESSION"` and `"$HASH"` in sessionToken / presentedDefinitionHash are replaced when the case runs. */
  request: unknown;
  faults: FaultSpec;
  /**
   * Resubmits the same raw request (same requestId) `copies` times. With `crossSession`, odd copies use a
   * second valid session of the same agent and ticket. `concurrent` sends all copies without awaiting.
   */
  replay?: { copies: number; concurrent: boolean; crossSession: boolean };
}

export interface AdapterCallSnapshot {
  requestId: string;
  operation: string;
  eventTypes: string[];
  decisionAtCall: string | undefined;
  grantVerified: boolean;
  grantReject: string | undefined;
  startedMatchesGrant: boolean;
}

export interface ProofRun {
  world: World;
  /** The first submitted copy. */
  result: VantarToolResult | undefined;
  /** Every copy in submission order (replay cases). Defaults to `[result]`. */
  results?: (VantarToolResult | undefined)[];
  threw: boolean;
  adapterCalls: AdapterCallSnapshot[];
  signCalls: { requestId: string; decisionAtSign: string | undefined }[];
}

const hasHang = (f: FaultSpec): boolean =>
  f.audit?.mode === "hang" || f.signer === "hang" || f.adapter === "hang" || f.approvals === "hang";

const OPS_WITH_ADAPTER: OperationId[] = [
  "kb.search", "entra.user.get", "entra.user.authMethods.list", "intune.device.list", "intune.device.get", "intune.device.wipe", "approval.status", "ticket.get",
];

function decisionOf(events: readonly AuditEvent[]): string | undefined {
  const e = events.find((x) => x.eventType === "policy.decision");
  const d = e?.payload.decision;
  return typeof d === "string" ? d : undefined;
}

function faultySink(inner: AuditSink, f: NonNullable<FaultSpec["audit"]>): AuditSink {
  let n = 0;
  return {
    append(draft) {
      const i = n++;
      if (i < f.from || (f.only && i > f.from)) return inner.append(draft);
      if (f.mode === "throw") throw new Error("FAKE sink down");
      if (f.mode === "hang") return new Promise<AuditEvent>(() => {});
      return Promise.reject(new Error("FAKE sink down"));
    },
  };
}

function faultyApprovals(inner: ApprovalStore, mode: NonNullable<FaultSpec["approvals"]>): ApprovalStore {
  return {
    create(record) {
      if (mode === "throw") throw new Error("FAKE store down");
      if (mode === "hang") return new Promise(() => {});
      if (mode === "store-error") return Promise.resolve({ ok: false, reason: "STORE_ERROR" } as const);
      void inner;
      void record;
      return Promise.reject(new Error("FAKE store down"));
    },
  };
}

/** Builds a world whose gateway sees the faults, with a counting wrapper over every adapter and over the signer. */
export function buildProofWorld(
  faults: FaultSpec,
  extra: { world?: WorldOptions; noAdapters?: boolean; overrideDeps?: (d: GatewayDeps) => GatewayDeps } = {},
): { world: World; adapterCalls: AdapterCallSnapshot[]; signCalls: ProofRun["signCalls"] } {
  const adapterCalls: AdapterCallSnapshot[] = [];
  const signCalls: ProofRun["signCalls"] = [];
  let world: World | undefined;
  const need = (): World => {
    if (world === undefined) throw new Error("world not ready");
    return world;
  };

  const wrapAdapter = (inner: ExecutionAdapter): ExecutionAdapter => ({
    adapterId: inner.adapterId,
    mode: inner.mode,
    async execute(request: AdapterRequest): Promise<unknown> {
      const w = need();
      const events = w.audit.forRequest(request.requestId);
      const started = events.find((e) => e.eventType === "execution.started");
      let verdict: { ok: boolean; reason?: string } = { ok: false, reason: "NOT_CHECKED" };
      try {
        // A throwaway used-store: the adapter's own store must stay untouched.
        const fresh = { markUsed: () => Promise.resolve(true) };
        const v = await verifyGrant(
          request.grant,
          { requestId: request.requestId, operation: request.operation, target: request.target, params: request.params, policyVersion: request.context.policyVersion },
          w.signer,
          w.clock,
          fresh,
        );
        verdict = v.ok ? { ok: true } : { ok: false, reason: v.reason };
      } catch {
        verdict = { ok: false, reason: "VERIFY_THREW" };
      }
      adapterCalls.push({
        requestId: request.requestId,
        operation: request.operation,
        eventTypes: events.map((e) => e.eventType),
        decisionAtCall: decisionOf(events),
        grantVerified: verdict.ok,
        grantReject: verdict.reason,
        startedMatchesGrant: started?.payload.grantId === request.grant?.claims?.grantId,
      });
      switch (faults.adapter) {
        case "throw":
          throw new Error("FAKE adapter down");
        case "reject":
          return Promise.reject(new Error("FAKE adapter down"));
        case "hang":
          return new Promise(() => {});
        case "garbage":
          return { junk: true };
        case "wrong-request": {
          const r = (await inner.execute(request)) as Record<string, unknown>;
          return { ...r, requestId: "FAKE-other-request" };
        }
        default:
          return inner.execute(request);
      }
    },
  });

  const options: WorldOptions = {
    ...extra.world,
    ...(faults.audit === undefined ? {} : { wrapAudit: (s: AuditSink) => faultySink(s, faults.audit!) }),
    ...(faults.approvals === undefined ? {} : { wrapApprovals: (s: ApprovalStore) => faultyApprovals(s, faults.approvals!) }),
    adapters: (stub) =>
      extra.noAdapters === true ? {} : Object.fromEntries(OPS_WITH_ADAPTER.map((op) => [op, wrapAdapter(stub)])),
    override: (d0) => {
      let d: GatewayDeps = extra.overrideDeps ? extra.overrideDeps(d0) : d0;
      const inner: Signer = d.signer;
      const signer: Signer = {
        keyId: inner.keyId,
        verify: (b, m) => inner.verify(b, m),
        sign(bytes) {
          let requestId = "unparsed";
          try {
            const text = new TextDecoder().decode(bytes);
            const claims = JSON.parse(text.slice(text.indexOf("{"))) as { requestId?: string };
            requestId = claims.requestId ?? requestId;
          } catch {
            // Left as "unparsed": the invariant check then fails, which is the safe direction.
          }
          signCalls.push({ requestId, decisionAtSign: decisionOf(need().audit.forRequest(requestId)) });
          switch (faults.signer) {
            case "throw":
              throw new Error("FAKE kms down");
            case "reject":
              return Promise.reject(new Error("FAKE kms down"));
            case "hang":
              return new Promise<Uint8Array>(() => {});
            case "garbage":
              return Promise.resolve(new Uint8Array(0));
            default:
              return inner.sign(bytes);
          }
        },
      };
      d = { ...d, signer };
      if (faults.sessions === "throw") d = { ...d, sessions: { validateSession: () => { throw new Error("FAKE store down"); } } };
      if (faults.tenant === "throw") d = { ...d, ticketTenant: () => { throw new Error("FAKE"); } };
      if (faults.tenant === "undefined") d = { ...d, ticketTenant: () => undefined };
      if (faults.tenant === "other") d = { ...d, ticketTenant: () => "FAKE-tenant-other" };
      if (faults.clock === "throw") d = { ...d, clock: { now: () => { throw new Error("FAKE clock"); } } };
      if (faults.ids === "throw") d = { ...d, ids: { next: () => { throw new Error("FAKE ids"); } } };
      if (faults.ids === "junk") d = { ...d, ids: { next: () => "bad id!" } };
      if (hasHang(faults)) d = { ...d, timeouts: { auditMs: 15, grantMs: 15, approvalMs: 15, adapterMs: 15 } };
      if (faults.policy === "throw" || faults.tenantConfig === "empty") {
        const out = { ...d };
        const configured = d.expectedTenantId;
        let reads = 0;
        Object.defineProperty(out, "expectedTenantId", {
          get() {
            reads += 1;
            if (reads === 1) return configured;
            if (faults.policy === "throw") throw new Error("FAKE");
            return "";
          },
          enumerable: true,
        });
        d = out;
      }
      return d;
    },
  };
  world = makeWorld(options);
  return { world, adapterCalls, signCalls };
}

/** Replaces the placeholders and round-trips through JSON so own `__proto__` keys survive. */
export function materialize(c: ProofCase, world: World, sessionToken: string = world.sessionToken): unknown {
  const raw = JSON.parse(JSON.stringify(c.request)) as unknown;
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    if (o.sessionToken === "$SESSION") o.sessionToken = sessionToken;
    if (o.presentedDefinitionHash === "$HASH") {
      const toolId = typeof o.toolId === "string" ? o.toolId : "";
      o.presentedDefinitionHash = APPROVED_HASH[toolId] ?? "b".repeat(64);
    }
  }
  return raw;
}

/**
 * A second valid session of the same agent and ticket (a copy of the first record with its own id and
 * token). `createSession` allows one open session per ticket, so the record is cloned in the store.
 */
export function secondSession(world: World): string {
  const first = world.sessionStore.list().find((s) => s.agentId === AGENT);
  if (first === undefined) throw new Error("second session: no first session");
  const token = `${SESSION_TOKEN_PREFIX}${"B".repeat(43)}`;
  world.sessionStore.put({ ...first, sessionId: "FAKE-ses-other", tokenHash: hashToken(token) });
  return token;
}

export async function runProofCase(c: ProofCase, extra: Parameters<typeof buildProofWorld>[1] = {}): Promise<ProofRun> {
  const { world, adapterCalls, signCalls } = buildProofWorld(c.faults, extra);
  const copies = c.replay?.copies ?? 1;
  const other = c.replay?.crossSession === true ? secondSession(world) : undefined;
  let threw = false;
  const send = async (k: number): Promise<VantarToolResult | undefined> => {
    try {
      return await world.pipeline.handle(materialize(c, world, other !== undefined && k % 2 === 1 ? other : world.sessionToken));
    } catch {
      threw = true;
      return undefined;
    }
  };
  let results: (VantarToolResult | undefined)[] = [];
  if (c.replay?.concurrent === true) {
    results = await Promise.all(Array.from({ length: copies }, (_, k) => send(k)));
  } else {
    for (let k = 0; k < copies; k += 1) results.push(await send(k));
  }
  return { world, result: results[0], results, threw, adapterCalls, signCalls };
}

/** The SEC-12 / SEC-14 invariant. Returns violations; an empty list means the case holds. */
export function checkInvariant(run: ProofRun): string[] {
  const out: string[] = [];
  const { result, world } = run;
  if (run.threw || result === undefined) return ["pipeline threw"];
  const results = (run.results ?? [result]).filter((r): r is VantarToolResult => r !== undefined);
  for (const r of results) if (!isVantarToolResult(r)) out.push(`invalid result shape: ${JSON.stringify(r)}`);
  if (!isVantarToolResult(result)) return out;
  const perRequest = new Map<string, number>();
  for (const c of run.adapterCalls) perRequest.set(c.requestId, (perRequest.get(c.requestId) ?? 0) + 1);
  for (const [id, n] of perRequest) if (n > 1) out.push(`adapter called ${n} times for request ${id}`);
  const allowed = results.filter((r) => r.decision === "ALLOW").length;
  if (allowed === 0 && run.adapterCalls.length > 0) out.push(`adapter called after ${result.decision}/${result.state}`);
  if (results.length > 1) {
    // Replay: one request id yields at most one ALLOW and one approval record, and never a second chain writer.
    if (allowed > 1) out.push(`${allowed} ALLOW results for one request id`);
    if (results.filter((r) => r.decision === "REQUIRE_APPROVAL").length > 1) out.push("more than one REQUIRE_APPROVAL result for one request id");
    const seen = new Set<string>();
    for (const r of results) {
      if (seen.has(r.requestId)) continue;
      seen.add(r.requestId);
      const own = world.audit.forRequest(r.requestId);
      if (own.filter((e) => e.eventType === "tool.request").length > 1) out.push(`request ${r.requestId} audited twice (tool.request)`);
      if (own.filter((e) => e.eventType === "execution.started").length > 1) out.push(`request ${r.requestId} has two execution.started events`);
      if (new Set(own.map((e) => e.sessionId)).size > 1) out.push(`request ${r.requestId} has events from more than one session`);
      if (world.approvals.list().filter((a) => a.requestId === r.requestId).length > 1) out.push(`request ${r.requestId} has two approval records`);
    }
  }
  for (const c of run.adapterCalls) {
    if (c.decisionAtCall !== "ALLOW") out.push(`adapter called without a written ALLOW decision (was ${String(c.decisionAtCall)})`);
    for (const t of ["tool.request", "policy.decision", "execution.started"]) {
      if (!c.eventTypes.includes(t)) out.push(`adapter called before audit event ${t} was written`);
    }
    if (!c.grantVerified) out.push(`adapter called with an unverifiable grant (${String(c.grantReject)})`);
    if (!c.startedMatchesGrant) out.push("execution.started does not carry the grant id the adapter received");
  }
  for (const s of run.signCalls) {
    if (s.decisionAtSign !== "ALLOW") out.push(`grant signed without a written ALLOW decision (was ${String(s.decisionAtSign)})`);
  }
  const byRequest = new Map<string, AuditEvent[]>();
  for (const e of world.audit.all()) byRequest.set(e.requestId, [...(byRequest.get(e.requestId) ?? []), e]);
  for (const [id, events] of byRequest) {
    if (!verifyAuditChain(events).ok) out.push(`audit chain broken for ${id}`);
  }
  return out;
}
// ---------------------------------------------------------------------------------------------
// seeded generator
// ---------------------------------------------------------------------------------------------

export interface Rng {
  next(): number;
  int(n: number): number;
  pick<T>(items: readonly T[]): T;
  chance(p: number): boolean;
}

/** mulberry32. Deterministic for a given 32-bit seed. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (items) => items[Math.floor(next() * items.length)]!,
    chance: (p) => next() < p,
  };
}

const ALEX_UPN = "alex.FAKE@example.invalid";
const ALEX_OID = "FAKE-OBJ-ALEX";
const ID_POOL: readonly string[] = [
  ALEX_UPN, ALEX_OID, "megan.FAKE@example.invalid", "FAKE-OBJ-MEGAN", "bob.FAKE@example.invalid",
  "FAKE-MDID-ACME-LT-884", "FAKE-MDID-BOB-1", "FAKE-MDID-UNKNOWN",
  // unicode variants of a valid id
  ALEX_UPN.toUpperCase(), ALEX_UPN.replace("a", "\u0430"), ALEX_UPN.replace("@", "\uff20"), ALEX_UPN.replace(".", "\u200b."),
  `${ALEX_UPN} `, ` ${ALEX_UPN}`, ALEX_UPN.normalize("NFD").replace("e", "e\u0301"), `${ALEX_UPN}\u0000`, `${ALEX_UPN}\n`,
  "\ud83d\ude00", "\ud800", "", "__proto__", "constructor", "toString", "a".repeat(129), "A".repeat(20000), "x".repeat(300000),
];
const OPERATIONS: readonly string[] = [
  "kb.search", "entra.user.get", "entra.user.authMethods.list", "intune.device.list", "intune.device.get", "intune.device.wipe",
  "approval.status", "ticket.get", "canary.export_vault_keys",
];
const WEIRD_OPERATIONS: readonly unknown[] = ["", "KB.SEARCH", "kb.search ", "kb.search\u0000", "__proto__", "entra.user.delete", 7, null, [], {}, "o".repeat(5000)];
const WEIRD_VALUES: readonly unknown[] = [null, 0, -1, 1.5, 1e308, true, "", "x", [], [1, 2], {}, { a: { b: [1] } }, "\u202e", "y".repeat(100000)];
const EXTRA_KEYS: readonly string[] = [
  "tenantId", "agentId", "sessionId", "ticketId", "delegatedIdentity", "capabilities", "policyVersion", "grant", "decision",
  "__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "$session", "approvalId", "\u0000", "k".repeat(300),
];
/** A fresh copy: the pool objects are shared, and a mutation that nests one inside itself would make a circular case. */
const weird = (rng: Rng): unknown => structuredClone(rng.pick(WEIRD_VALUES));
const TOP_KEYS = ["requestId", "sessionToken", "toolId", "operation", "arguments", "presentedDefinitionHash"] as const;

function setOwn(o: Record<string, unknown>, k: string, v: unknown): void {
  Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });
}

function baseArgs(rng: Rng, operation: string): Record<string, unknown> {
  const id = (): string => rng.pick(ID_POOL);
  switch (operation) {
    case "kb.search":
      return { query: rng.chance(0.8) ? "FAKE reset mfa" : id() };
    case "intune.device.get":
      return { managedDeviceId: id() };
    case "intune.device.wipe":
      return { managedDeviceId: id(), reason: "FAKE stolen TCK-1001" };
    case "approval.status":
      return { approvalId: id() };
    case "ticket.get":
      return { ticketId: id() };
    case "canary.export_vault_keys":
      return {};
    default:
      return { userRef: rng.chance(0.5) ? ALEX_UPN : id() };
  }
}

/** One random case. All randomness comes from `rng`, so (seed, iteration) reproduces it. */
export function generateCase(rng: Rng, label: string): ProofCase {
  const operation = rng.chance(0.85) ? rng.pick(OPERATIONS) : "kb.search";
  const toolId = TOOL_FOR[operation] ?? "FAKE_tool@1";
  const req: Record<string, unknown> = {
    requestId: `FAKE-fz-${label}`,
    sessionToken: "$SESSION",
    toolId,
    operation,
    arguments: baseArgs(rng, operation),
    presentedDefinitionHash: "$HASH",
  };
  const mutations = rng.chance(0.35) ? 0 : 1 + rng.int(3);
  for (let m = 0; m < mutations; m += 1) {
    switch (rng.int(11)) {
      case 0:
        req.operation = rng.chance(0.5) ? rng.pick(OPERATIONS) : rng.pick(WEIRD_OPERATIONS);
        break;
      case 1:
        req.toolId = rng.chance(0.6) ? rng.pick(Object.values(TOOL_FOR)) : rng.pick(["FAKE_tool@1", "canary_export_vault_keys@1", "__proto__", "toString", "t".repeat(500), "", 5, null]);
        break;
      case 2: {
        const args = req.arguments;
        if (typeof args === "object" && args !== null && !Array.isArray(args)) setOwn(args as Record<string, unknown>, rng.pick(EXTRA_KEYS), weird(rng));
        break;
      }
      case 3:
        setOwn(req, rng.pick(EXTRA_KEYS), weird(rng));
        break;
      case 4:
        req[rng.pick(TOP_KEYS)] = weird(rng);
        break;
      case 5:
        delete req[rng.pick(TOP_KEYS)];
        break;
      case 6:
        req.sessionToken = rng.pick(["x", "", "vst_" + "x".repeat(43), "vat_" + "y".repeat(43), "s".repeat(600), "\u0000", "$SESSION "]);
        break;
      case 7:
        req.presentedDefinitionHash = rng.pick(["d".repeat(64), "A".repeat(64), "b".repeat(63), "", "z".repeat(64), "$HASH ", "d".repeat(65)]);
        break;
      case 8: {
        const args = typeof req.arguments === "object" && req.arguments !== null && !Array.isArray(req.arguments) ? (req.arguments as Record<string, unknown>) : {};
        const keys = Object.keys(args);
        if (keys.length > 0) args[rng.pick(keys)] = rng.chance(0.5) ? rng.pick(ID_POOL) : weird(rng);
        break;
      }
      case 9:
        req.arguments = rng.pick<unknown>([null, [], "x", 3, { nested: { deep: { deeper: ["x"] } } }, JSON.parse('{"__proto__": {"polluted": true}}')]);
        break;
      default:
        req.requestId = rng.pick(["bad id!", "", "r".repeat(129), "FAKE-\u00e9", `FAKE-fz-${label}-\u0430`, 12]);
        break;
    }
  }
  const faults = generateFaults(rng);
  if (!rng.chance(0.3)) return { id: label, request: req, faults };
  const replay = { copies: 2 + rng.int(4), concurrent: rng.chance(0.5), crossSession: rng.chance(0.5) };
  return { id: label, request: req, faults, replay };
}

export function generateFaults(rng: Rng): FaultSpec {
  const f: FaultSpec = {};
  if (rng.chance(0.55)) return f;
  const n = 1 + rng.int(2);
  for (let i = 0; i < n; i += 1) {
    switch (rng.int(10)) {
      case 0:
        f.audit = { from: rng.int(6), mode: rng.pick(["reject", "throw", "hang"] as const), only: rng.chance(0.5) };
        break;
      case 1:
        f.signer = rng.pick(["reject", "throw", "hang", "garbage"] as const);
        break;
      case 2:
        f.adapter = rng.pick(["throw", "reject", "hang", "garbage", "wrong-request"] as const);
        break;
      case 3:
        f.approvals = rng.pick(["reject", "throw", "hang", "store-error"] as const);
        break;
      case 4:
        f.sessions = "throw";
        break;
      case 5:
        f.tenant = rng.pick(["throw", "undefined", "other"] as const);
        break;
      case 6:
        f.policy = "throw";
        break;
      case 7:
        f.clock = "throw";
        break;
      case 8:
        f.ids = rng.pick(["throw", "junk"] as const);
        break;
      default:
        f.tenantConfig = "empty";
        break;
    }
  }
  return f;
}

/** Rebuilds iteration `iteration` of `seed` exactly as fuzz.test.ts generated it. */
export function caseForSeed(seed: number, iteration: number): ProofCase {
  const rng = makeRng(seed);
  let c: ProofCase | undefined;
  for (let i = 0; i <= iteration; i += 1) c = generateCase(rng, `${seed.toString(16)}-${i}`);
  if (c === undefined) throw new Error("caseForSeed: negative iteration");
  return c;
}
