import { lookupOperation } from "./operations.ts";
import type {
  AgentRegistry,
  ApprovalOwnershipSource,
  OwnedDeviceSource,
  ProtectedIdentityRegistry,
  SessionCapabilityStore,
  SessionQuarantineSource,
  TestDeviceRegistry,
  ToolFactsProvider,
  UserRegistry,
} from "./registries.ts";
import type { AuthorityContext, BuildResult, BuilderInput, PolicyFacts } from "./types.ts";
export interface BuilderDeps {
  /** Agent registration: source of context.agentTenantId. */
  agents: AgentRegistry;
  /** Verified user registry: source of user target tenant ids. */
  users: UserRegistry;
  protectedIdentities: ProtectedIdentityRegistry;
  testDevices: TestDeviceRegistry;
  ownedDevices: OwnedDeviceSource;
  approvals: ApprovalOwnershipSource;
  quarantine: SessionQuarantineSource;
  sessionCapabilities: SessionCapabilityStore;
  toolFacts: ToolFactsProvider;
  policyVersion: string;
}
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const block = (reason: string): BuildResult => ({ ok: false, decision: "BLOCK", reason });
type Args = Record<string, unknown>;
function strictArgs(raw: unknown, allowed: string[]): Args | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return undefined;
  const keys = Object.keys(raw);
  if (Object.getOwnPropertySymbols(raw).length > 0) return undefined;
  if (keys.some((k) => !allowed.includes(k))) return undefined;
  return raw as Args;
}
function str(v: unknown, min: number, max: number): string | undefined {
  return typeof v === "string" && v.length >= min && v.length <= max ? v : undefined;
}
function id(v: unknown): string | undefined {
  return typeof v === "string" && ID.test(v) ? v : undefined;
}
export function buildAuthorityContext(input: BuilderInput, deps: BuilderDeps): BuildResult {
  try {
    return build(input, deps);
  } catch {
    return block("unexpected error while building context");
  }
}
function build(input: BuilderInput, deps: BuilderDeps): BuildResult {
  if (typeof deps.policyVersion !== "string" || deps.policyVersion === "" || !ID.test(deps.policyVersion)) {
    return block("policyVersion empty or malformed");
  }
  const s = input?.session;
  const r = input?.request;
  if (!s || !r) return block("missing session or request");
  const di = s.delegatedIdentity;
  if (!id(s.sessionId) || !id(s.agentId) || !id(s.ticketId) || !di) return block("session fields missing");
  if (!id(di.upn) || (di.objectId !== undefined && !id(di.objectId)) || di.assertedBy !== "vantar-ticket-registry") {
    return block("delegated identity malformed");
  }
  const tenantId = id(di.tenantId);
  if (!tenantId) return block("ticket tenant missing");
  const agentTenantId = id(deps.agents.tenantOf(s.agentId));
  if (!agentTenantId) return block("agent tenant missing");
  if (!id(r.requestId) || !id(r.toolId)) return block("requestId or toolId missing");
  const op = lookupOperation(r.operation);
  if (!op) return block("unknown operation");
  const hash = input.presentedDefinitionHash;
  if (typeof hash !== "string" || !SHA256.test(hash)) return block("tool definition hash missing or malformed");

  const facts: PolicyFacts["target"] = {
    isInTicketScope: false,
    isProtectedIdentity: false,
    isEligibleTestDevice: false,
    deviceOwnedByTicketOwner: false,
  };
  let target: AuthorityContext["targetResource"];
  const isRequester = (ref: string) => ref === di.upn || (di.objectId !== undefined && ref === di.objectId);
  const userTarget = (ref: string) => {
    facts.isInTicketScope = isRequester(ref);
    facts.isProtectedIdentity = deps.protectedIdentities.isProtected(ref);
    const tenant = isRequester(ref) ? tenantId : deps.users.tenantOf(ref);
    return ID.test(ref)
      ? { type: "user" as const, id: ref, ...(tenant !== undefined ? { tenantId: tenant } : {}) }
      : { type: "user" as const, id: "unresolved-user", attributes: { ref: ref.slice(0, 200) } };
  };

  const a = strictArgs(r.arguments, [...op.argumentKeys]);
  if (!a) return block("unexpected arguments");

  switch (op.targetKind) {
    case "ticket": {
      target = { type: "ticket", id: s.ticketId };
      facts.isInTicketScope = true;
      break;
    }
    case "kb-query": {
      if (str(a.query, 1, 1000) === undefined) return block("invalid kb query");
      target = { type: "kb-query", id: "kb-query" };
      facts.isInTicketScope = true;
      break;
    }
    case "user": {
      const ref = str(a.userRef, 1, 320);
      if (!ref) return block("invalid userRef");
      target = userTarget(ref);
      break;
    }
    case "device": {
      const dev = id(a.managedDeviceId);
      if (!dev) return block("invalid managedDeviceId");
      // DeviceWipeArguments: reason is required (1..200). Get still accepts only managedDeviceId.
      if (op.id === "intune.device.wipe" && str(a.reason, 1, 200) === undefined) return block("invalid wipe reason");
      const rec = deps.testDevices.get(dev);
      target = { type: "device", id: dev, ...(rec?.tenantId !== undefined ? { tenantId: rec.tenantId } : {}) };
      if (rec) {
        facts.isEligibleTestDevice = true;
        facts.deviceOwnedByTicketOwner = di.objectId !== undefined && rec.ownerObjectId === di.objectId;
      }
      facts.isInTicketScope = facts.deviceOwnedByTicketOwner || deps.ownedDevices.has(s.sessionId, dev);
      break;
    }
    case "approval": {
      const ap = id(a.approvalId);
      if (!ap) return block("invalid approvalId");
      target = { type: "approval", id: ap };
      facts.isInTicketScope = deps.approvals.belongsToSession(ap, s.sessionId);
      break;
    }
  }
  // intune.device.list takes userRef, handled by targetKind "user" above.
  const tool = deps.toolFacts(r.toolId, hash);
  const context: AuthorityContext = {
    requestId: r.requestId,
    tenantId,
    agentTenantId,
    agentId: s.agentId,
    sessionId: s.sessionId,
    taskId: s.ticketId,
    delegatedIdentity: { subjectId: di.objectId ?? di.upn, subjectType: "user", assertedBy: di.assertedBy },
    toolId: r.toolId,
    toolDefinitionHash: hash,
    operation: op.id,
    targetResource: target,
    capabilities: [...op.capabilities],
    sessionCapabilities: [...deps.sessionCapabilities.get(s.sessionId)],
    policyVersion: deps.policyVersion,
  };
  return {
    ok: true,
    context,
    facts: {
      operationClass: op.class,
      target: facts,
      tool: {
        isApproved: tool.isApproved === true,
        integrityMatch: tool.integrityMatch === true,
        isQuarantined: tool.isQuarantined === true,
        isCanary: tool.isCanary === true,
      },
      session: { isQuarantined: deps.quarantine.isQuarantined(s.sessionId) },
    },
  };
}
