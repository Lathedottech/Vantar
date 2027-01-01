import { a, defineData, type ClientSchema } from "@aws-amplify/backend";

// Workspace data models (B-007). Fields follow packages/contracts/schemas/vantar-contracts.schema.json
// one to one. Access follows docs/05-engineering/api-contracts.md section 4 and is listed in
// docs/02-aws/data-permission-matrix.md.
//
// Rules for this file:
// - No model may hold token material. Agent token hashes are written to the Agent table by a Lambda
//   (B-017) as an attribute the GraphQL schema does not declare, so AppSync never returns them.
// - No group gets create, update or delete unless the contract says so. Approval and Ticket are
//   written by backend functions (gateway, approval resolver), never by a signed-in user.
// - AuditEvent and Session are not models here. They live in amplify/storage, outside AppSync.

// operation and target.type keep the contract values (ticket.get, kb-query...). GraphQL enum values cannot
// contain dots or hyphens, so these two are strings here. Only backend functions write them, and they
// validate against the contract enum (OperationId, TargetResource.type) before writing.
export const schema = a.schema({
  AgentStatus: a.enum(["ACTIVE", "DISABLED"]),
  TicketStatus: a.enum(["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "RESOLVED", "ESCALATED"]),
  ApprovalStatus: a.enum(["PENDING", "APPROVED", "EXECUTED", "REJECTED", "EXPIRED", "BLOCKED", "FAILED"]),
  ExecutionStatus: a.enum(["OK", "ACCEPTED", "DENIED", "RETRY_LATER", "ERROR", "OUTCOME_UNKNOWN"]),

  Requester: a.customType({
    upn: a.string().required(),
    objectId: a.string(),
  }),
  ApprovalTarget: a.customType({
    type: a.string().required(),
    id: a.string().required(),
  }),
  ExecutionOutcome: a.customType({
    status: a.ref("ExecutionStatus").required(),
    executedAt: a.datetime(),
  }),

  // Agent registration. tenantId is the agent's tenant (D-071, AuthorityContext.agentTenantId).
  Agent: a
    .model({
      agentId: a.string().required(),
      tenantId: a.string().required(),
      status: a.ref("AgentStatus").required(),
    })
    .identifier(["agentId"])
    .authorization((allow) => [
      allow.group("Admin").to(["create", "update", "read"]),
      allow.group("Viewer").to(["read"]),
    ]),

  // Contract: Ticket. Filled by the ticket source, never by the agent (D-071).
  Ticket: a
    .model({
      ticketId: a.string().required(),
      tenantId: a.string().required(),
      requester: a.ref("Requester").required(),
      subject: a.string().required(),
      body: a.string().required(),
      assignedAgentId: a.string().required(),
      status: a.ref("TicketStatus").required(),
      createdAt: a.datetime().required(),
    })
    .identifier(["ticketId"])
    .authorization((allow) => [allow.groups(["Admin", "Approver", "Viewer"]).to(["read"])]),

  // Contract: ApprovalRecord. Created by the gateway, resolved by resolveApproval (B-012).
  Approval: a
    .model({
      approvalId: a.string().required(),
      requestId: a.string().required(),
      agentId: a.string().required(),
      sessionId: a.string().required(),
      taskId: a.string().required(),
      operation: a.string().required(),
      target: a.ref("ApprovalTarget").required(),
      targetSummary: a.json().required(),
      argsDigest: a.string().required(),
      policyVersion: a.string().required(),
      status: a.ref("ApprovalStatus").required(),
      requestedAt: a.datetime().required(),
      expiresAt: a.datetime().required(),
      resolvedBy: a.string(),
      resolvedAt: a.datetime(),
      executionOutcome: a.ref("ExecutionOutcome"),
      version: a.integer().required(),
    })
    .identifier(["approvalId"])
    .secondaryIndexes((index) => [index("status").sortKeys(["requestedAt"]).queryField("listApprovalsByStatus")])
    .authorization((allow) => [allow.groups(["Admin", "Approver", "Viewer"]).to(["read"])]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: { defaultAuthorizationMode: "userPool" },
});
