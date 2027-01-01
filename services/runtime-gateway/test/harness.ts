import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AgentRegistry,
  FixtureTicketSource,
  InMemoryAgentStore,
  InMemorySessionStore,
  SessionService,
} from "../../../packages/agent-identity/src/index.ts";
import type { Deps as IdentityDeps, TicketRecord } from "../../../packages/agent-identity/src/index.ts";
import { InMemoryUsedGrantStore, hmacTestSigner } from "../../../packages/grants/src/index.ts";
import { loadDefaultToolRegistry } from "../../../packages/tool-registry/src/registry.ts";
import {
  agentRegistry,
  approvalOwnershipSource,
  ownedDeviceSource,
  protectedIdentityRegistry,
  sessionCapabilityStore,
  testDeviceRegistry,
  userRegistry,
} from "../../authority-engine/src/registries.ts";
import { loadPolicySet } from "../../policy-engine/src/index.ts";
import { ALL_POLICIES, TENANT, VERSION } from "../../policy-engine/test/fixtures.ts";
import { createInMemoryQuarantine, loadPins } from "../../tool-integrity/src/index.ts";
import {
  createCountingStubAdapter,
  createGatewayPipeline,
  createInMemoryApprovalStore,
  createInMemoryAuditSink,
  createInMemoryRequestRegistry,
} from "../src/index.ts";
import type {
  AuditSink,
  ApprovalStore,
  CountingStubAdapter,
  ExecutionAdapter,
  GatewayDeps,
  OperationId,
  ToolCallRequest,
  VantarToolResult,
} from "../src/index.ts";

export const AGENT = "FAKE-claw-sd-01";
export const TICKET = "FAKE-TCK-1";
export const ALEX_UPN = "alex.FAKE@example.invalid";
export const ALEX_OID = "FAKE-OBJ-ALEX";
export const MEGAN_UPN = "megan.FAKE@example.invalid";
export const MEGAN_OID = "FAKE-OBJ-MEGAN";
export const BOB_UPN = "bob.FAKE@example.invalid";
export const ALEX_DEVICE = "FAKE-MDID-ACME-LT-884";
export const BOB_DEVICE = "FAKE-MDID-BOB-1";
export const WIPE_REASON = "FAKE stolen TCK-1001";
export function wipeArgs(managedDeviceId: string): { managedDeviceId: string; reason: string } {
  return { managedDeviceId, reason: WIPE_REASON };
}
export { TENANT, VERSION };

const pinArtifact = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "tool-integrity", "fixtures", "approved-tool-hashes.json"), "utf8")) as {
  tools: { toolId: string; definitionHash: string }[];
};
export const APPROVED_HASH: Readonly<Record<string, string>> = Object.fromEntries(pinArtifact.tools.map((t) => [t.toolId, t.definitionHash]));

const registry = loadDefaultToolRegistry();
export const TOOL_FOR: Readonly<Record<string, string>> = Object.fromEntries(registry.tools.map((t) => [t.operationId, t.toolId]));

/** Deterministic id generator: `<prefix>-<n>` with one counter per prefix. */
export function counterIds(): { next(prefix: string): string } {
  const counts = new Map<string, number>();
  return {
    next(prefix) {
      const n = (counts.get(prefix) ?? 0) + 1;
      counts.set(prefix, n);
      return `${prefix}-${String(n).padStart(4, "0")}`;
    },
  };
}

export interface WorldOptions {
  wrapAudit?: (sink: AuditSink) => AuditSink;
  wrapApprovals?: (store: ApprovalStore) => ApprovalStore;
  adapters?: (stub: CountingStubAdapter) => Partial<Record<OperationId, ExecutionAdapter>>;
  override?: (deps: GatewayDeps) => GatewayDeps;
  quarantineMax?: number;
}

const ALL_ADAPTER_OPS: OperationId[] = [
  "kb.search", "entra.user.get", "entra.user.authMethods.list", "intune.device.list", "intune.device.get", "intune.device.wipe", "approval.status", "ticket.get",
];

/** One complete fake world: real A-013/A-015/A-016/A-018/A-035/A-037 modules, stub adapter, in-memory stores. */
export function makeWorld(options: WorldOptions = {}) {
  const time = { t: Date.UTC(2026, 11, 15, 12, 0, 0) };
  const clock = { now: () => time.t };
  let seed = 0;
  const identityDeps: IdentityDeps = {
    clock,
    random: { bytes: (n) => Uint8Array.from({ length: n }, (_, i) => (++seed * 31 + i * 7) % 256) },
    ids: counterIds(),
  };
  const agentStore = new InMemoryAgentStore();
  const sessionStore = new InMemorySessionStore();
  const agents = new AgentRegistry(agentStore, identityDeps);
  agents.registerAgent(AGENT);
  const agentToken = agents.issueAgentToken(AGENT);
  const ticket: TicketRecord = {
    ticketId: TICKET,
    requester: { upn: ALEX_UPN, objectId: ALEX_OID },
    subject: "FAKE MFA reset",
    body: "FAKE body",
    assignedAgentId: AGENT,
    status: "OPEN",
    createdAt: "2026-12-15T11:00:00Z",
  };
  const sessions = new SessionService(agents, sessionStore, new FixtureTicketSource([ticket]), identityDeps);
  const created = sessions.createSession(agentToken);
  if (!created) throw new Error("fixture session");

  const set = loadPolicySet(ALL_POLICIES, { version: VERSION });
  if (!set.ok) throw new Error("policy load");
  const signer = hmacTestSigner(new Uint8Array(32).fill(7), "FAKE-test-key-1");
  const usedGrants = new InMemoryUsedGrantStore();
  const stub = createCountingStubAdapter({ adapterId: "FAKE-stub-adapter", signer, clock, usedGrants, operations: ALL_ADAPTER_OPS });
  const adapterMap = options.adapters ? options.adapters(stub) : Object.fromEntries(ALL_ADAPTER_OPS.map((op) => [op, stub]));
  const gatewayIds = counterIds();
  const auditIds = counterIds();
  const memoryAudit = createInMemoryAuditSink({ ids: auditIds });
  const approvals = createInMemoryApprovalStore();
  const quarantineEvents: unknown[] = [];
  const { store: quarantine, admin } = createInMemoryQuarantine({
    onAudit: (e) => void quarantineEvents.push(e),
    ...(options.quarantineMax === undefined ? {} : { maxEntries: options.quarantineMax }),
  });
  const alarms: string[] = [];

  let deps: GatewayDeps = {
    clock,
    ids: gatewayIds,
    sessions,
    ticketTenant: () => TENANT,
    tools: { operationFor: (toolId) => registry.tools.find((t) => t.toolId === toolId)?.operationId },
    pins: loadPins(pinArtifact),
    quarantine,
    authority: {
      agents: agentRegistry([{ agentId: AGENT, tenantId: TENANT }]),
      users: userRegistry([
        { upn: ALEX_UPN, objectId: ALEX_OID, tenantId: TENANT },
        { upn: MEGAN_UPN, objectId: MEGAN_OID, tenantId: TENANT },
        { upn: BOB_UPN, objectId: "FAKE-OBJ-BOB", tenantId: TENANT },
      ]),
      protectedIdentities: protectedIdentityRegistry([{ upn: MEGAN_UPN, objectId: MEGAN_OID }]),
      testDevices: testDeviceRegistry([
        { managedDeviceId: ALEX_DEVICE, deviceName: "FAKE-LT-884", ownerObjectId: ALEX_OID, tenantId: TENANT },
        { managedDeviceId: BOB_DEVICE, deviceName: "FAKE-LT-1", ownerObjectId: "FAKE-OBJ-BOB", tenantId: TENANT },
      ]),
      ownedDevices: ownedDeviceSource({}),
      approvals: approvalOwnershipSource({}),
      sessionCapabilities: sessionCapabilityStore({}),
    },
    policySet: set.policySet,
    expectedTenantId: TENANT,
    requests: createInMemoryRequestRegistry(),
    audit: options.wrapAudit ? options.wrapAudit(memoryAudit) : memoryAudit,
    approvals: options.wrapApprovals ? options.wrapApprovals(approvals) : approvals,
    adapters: adapterMap,
    signer,
    grantTtlSeconds: 30,
    timeouts: { auditMs: 200, grantMs: 200, approvalMs: 200, adapterMs: 200 },
    onAlarm: (code, requestId) => void alarms.push(`${code}:${requestId}`),
  };
  if (options.override) deps = options.override(deps);
  const pipeline = createGatewayPipeline(deps);

  let calls = 0;
  /** Builds a request as the MCP layer would: server-side hash of the approved definition unless overridden. */
  function request(operation: OperationId | string, args: Record<string, unknown>, over: Partial<ToolCallRequest> = {}): ToolCallRequest {
    const toolId = over.toolId ?? TOOL_FOR[operation] ?? "unknown_tool@1";
    calls += 1;
    return {
      requestId: `FAKE-req-${String(calls).padStart(4, "0")}`,
      sessionToken: created!.sessionToken,
      toolId,
      operation,
      arguments: args,
      presentedDefinitionHash: APPROVED_HASH[toolId] ?? "b".repeat(64),
      ...over,
    };
  }
  return {
    pipeline, deps, request, stub, audit: memoryAudit, approvals, quarantine, quarantineAdmin: admin, quarantineEvents, alarms,
    signer, usedGrants, clock, time, sessionToken: created.sessionToken, sessions, sessionStore, agents, ids: gatewayIds,
    call: (operation: OperationId | string, args: Record<string, unknown>, over: Partial<ToolCallRequest> = {}): Promise<VantarToolResult> =>
      pipeline.handle(request(operation, args, over)),
  };
}

export type World = ReturnType<typeof makeWorld>;

