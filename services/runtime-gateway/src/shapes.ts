import { isGrant } from "../../../packages/grants/src/index.ts";
import { isVantarToolResult } from "../../mcp-server/src/result.ts";
import type { AdapterRequest, AdapterResponse, OperationId, ToolCallRequest } from "./types.ts";

/** Strict structural check of the agent-facing result (contract VantarToolResult). Reused from the MCP layer. */
export { isVantarToolResult };

export const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
export const SHA256 = /^[a-f0-9]{64}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

export const OPERATION_IDS: readonly OperationId[] = [
  "ticket.get",
  "kb.search",
  "entra.user.get",
  "entra.user.authMethods.list",
  "intune.device.list",
  "intune.device.get",
  "intune.device.wipe",
  "approval.status",
  "canary.export_vault_keys",
];

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return (proto === Object.prototype || proto === null) && Object.getOwnPropertySymbols(v).length === 0;
}

export const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
export const isSha256 = (v: unknown): v is string => typeof v === "string" && SHA256.test(v);
export const isOperationId = (v: unknown): v is OperationId => typeof v === "string" && (OPERATION_IDS as readonly string[]).includes(v);

function onlyKeys(o: Record<string, unknown>, allowed: readonly string[], required: readonly string[]): boolean {
  return Object.keys(o).every((k) => allowed.includes(k)) && required.every((k) => Object.hasOwn(o, k));
}

const REQUEST_KEYS = ["requestId", "sessionToken", "toolId", "operation", "arguments", "presentedDefinitionHash"] as const;

/**
 * Strict parse of what the MCP layer hands over. Every field outside the six below is refused,
 * so an agent cannot smuggle identity, tenant, capabilities, policy version or a grant through
 * the request. Returns undefined for anything else.
 */
export function parseToolCallRequest(raw: unknown): ToolCallRequest | undefined {
  if (!isPlainObject(raw) || !onlyKeys(raw, REQUEST_KEYS, REQUEST_KEYS)) return undefined;
  const { requestId, sessionToken, toolId, operation, arguments: args, presentedDefinitionHash } = raw;
  if (!isId(requestId) || !isId(toolId) || !isSha256(presentedDefinitionHash)) return undefined;
  if (typeof sessionToken !== "string" || sessionToken.length < 1 || sessionToken.length > 512) return undefined;
  if (typeof operation !== "string" || operation.length < 1 || operation.length > 64) return undefined;
  if (!isPlainObject(args)) return undefined;
  return { requestId, sessionToken, toolId, operation, arguments: args, presentedDefinitionHash };
}

const RESPONSE_KEYS = ["requestId", "status", "executedAt", "mode", "errorCode", "retryAfterSeconds", "upstream", "data"];
const ADAPTER_ERROR_CODES = [
  "GRANT_INVALID", "OPERATION_NOT_ALLOWED", "TARGET_MISMATCH", "PRECONDITION_FAILED", "TARGET_NOT_FOUND",
  "PERMISSION_MISSING", "THROTTLED", "UPSTREAM_UNAVAILABLE", "TIMEOUT_OUTCOME_UNKNOWN", "INVALID_RESPONSE", "INTERNAL",
];
const ADAPTER_STATUSES = ["OK", "ACCEPTED", "DENIED", "RETRY_LATER", "ERROR"];

function isUpstream(v: unknown): boolean {
  if (!isPlainObject(v) || !onlyKeys(v, ["service", "httpStatus", "requestId", "clientRequestId"], ["service", "httpStatus"])) return false;
  const short = (x: unknown) => typeof x === "string" && x.length >= 1 && x.length <= 64;
  return (
    v.service === "graph" &&
    typeof v.httpStatus === "number" && Number.isInteger(v.httpStatus) && v.httpStatus >= 100 && v.httpStatus <= 599 &&
    (v.requestId === undefined || short(v.requestId)) &&
    (v.clientRequestId === undefined || short(v.clientRequestId))
  );
}

/** Structural check of contract AdapterResponse, including its status rules. */
export function isAdapterResponse(v: unknown): v is AdapterResponse {
  if (!isPlainObject(v) || !onlyKeys(v, RESPONSE_KEYS, ["requestId", "status", "executedAt", "mode"])) return false;
  if (!isId(v.requestId)) return false;
  if (typeof v.status !== "string" || !ADAPTER_STATUSES.includes(v.status)) return false;
  if (typeof v.executedAt !== "string" || v.executedAt.length > 40 || !DATE_TIME.test(v.executedAt)) return false;
  if (v.mode !== "live" && v.mode !== "dry-run") return false;
  if (v.errorCode !== undefined && (typeof v.errorCode !== "string" || !ADAPTER_ERROR_CODES.includes(v.errorCode))) return false;
  if (v.retryAfterSeconds !== undefined && !(typeof v.retryAfterSeconds === "number" && Number.isInteger(v.retryAfterSeconds) && v.retryAfterSeconds >= 0 && v.retryAfterSeconds <= 86400)) return false;
  if (v.upstream !== undefined && !isUpstream(v.upstream)) return false;
  if (v.data !== undefined && !isPlainObject(v.data)) return false;
  if ((v.status === "ERROR" || v.status === "DENIED") && v.errorCode === undefined) return false;
  if (v.status === "RETRY_LATER" && v.retryAfterSeconds === undefined) return false;
  return true;
}

/** Structural check of contract AdapterRequest. Used by adapters before they look at the grant. */
export function isAdapterRequest(v: unknown): v is AdapterRequest {
  if (!isPlainObject(v) || !onlyKeys(v, ["requestId", "operation", "target", "params", "grant", "context"], ["requestId", "operation", "target", "params", "grant", "context"])) return false;
  const t = v.target;
  const c = v.context;
  return (
    isId(v.requestId) &&
    isOperationId(v.operation) &&
    isPlainObject(t) && onlyKeys(t, ["type", "id"], ["type", "id"]) &&
    (t.type === "user" || t.type === "device" || t.type === "kb-query") && isId(t.id) &&
    isPlainObject(v.params) &&
    isGrant(v.grant) &&
    isPlainObject(c) && onlyKeys(c, ["agentId", "sessionId", "taskId", "policyVersion"], ["agentId", "sessionId", "taskId", "policyVersion"]) &&
    isId(c.agentId) && isId(c.sessionId) && isId(c.taskId) && isId(c.policyVersion)
  );
}
