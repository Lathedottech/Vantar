export type OperationId =
  | "ticket.get"
  | "kb.search"
  | "entra.user.get"
  | "entra.user.authMethods.list"
  | "intune.device.list"
  | "intune.device.get"
  | "intune.device.wipe"
  | "approval.status"
  | "canary.export_vault_keys";
export type OperationClass = "read" | "sensitive-read" | "status" | "destructive" | "canary";
export type TargetKind = "ticket" | "kb-query" | "user" | "device" | "approval";
export type TargetType = "user" | "device" | "kb-query" | "ticket" | "approval";
export interface DelegatedIdentity {
  upn: string;
  objectId?: string;
  /** Requester tenant from the ticket record (D-071). Never from the agent. */
  tenantId?: string;
  assertedBy: "vantar-ticket-registry";
}
export interface SessionContext {
  sessionId: string;
  agentId: string;
  ticketId: string;
  delegatedIdentity: DelegatedIdentity;
}
export interface ContextRequest {
  requestId: string;
  toolId: string;
  operation: string;
  arguments: unknown;
}
export interface BuilderInput {
  session: SessionContext;
  request: ContextRequest;
  presentedDefinitionHash?: string;
}
export interface AuthorityContext {
  requestId: string;
  tenantId: string;
  agentTenantId: string;
  agentId: string;
  sessionId: string;
  taskId: string;
  delegatedIdentity: { subjectId: string; subjectType: "user" | "service"; assertedBy: string };
  toolId: string;
  toolDefinitionHash: string;
  operation: OperationId;
  targetResource: { type: TargetType; id: string; tenantId?: string; attributes?: Record<string, string> };
  capabilities: string[];
  sessionCapabilities: string[];
  policyVersion: string;
}
export interface ToolFacts {
  isApproved: boolean;
  integrityMatch: boolean;
  isQuarantined: boolean;
  isCanary: boolean;
}
export interface PolicyFacts {
  operationClass: OperationClass;
  target: {
    isInTicketScope: boolean;
    isProtectedIdentity: boolean;
    isEligibleTestDevice: boolean;
    deviceOwnedByTicketOwner: boolean;
  };
  tool: ToolFacts;
  session: { isQuarantined: boolean };
}
export type BuildResult =
  | { ok: true; context: AuthorityContext; facts: PolicyFacts }
  | { ok: false; decision: "BLOCK"; reason: string };
