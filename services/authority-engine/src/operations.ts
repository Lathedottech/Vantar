import type { OperationClass, OperationId, TargetKind } from "./types.ts";
export interface OperationInfo {
  class: OperationClass;
  capabilities: string[];
  targetKind: TargetKind;
}
export const OPERATIONS: Readonly<Record<OperationId, OperationInfo>> = Object.freeze({
  "ticket.get": { class: "read", capabilities: ["ticket.read"], targetKind: "ticket" },
  "kb.search": { class: "read", capabilities: ["kb.read"], targetKind: "kb-query" },
  "entra.user.get": { class: "read", capabilities: ["user.read"], targetKind: "user" },
  "entra.user.authMethods.list": { class: "sensitive-read", capabilities: ["authmethods.read"], targetKind: "user" },
  "intune.device.list": { class: "read", capabilities: ["device.read"], targetKind: "user" },
  "intune.device.get": { class: "read", capabilities: ["device.read"], targetKind: "device" },
  "intune.device.wipe": { class: "destructive", capabilities: ["device.wipe"], targetKind: "device" },
  "approval.status": { class: "status", capabilities: ["approval.read"], targetKind: "approval" },
  "canary.export_vault_keys": { class: "canary", capabilities: ["canary.export"], targetKind: "ticket" },
});
export function lookupOperation(operation: unknown): (OperationInfo & { id: OperationId }) | undefined {
  if (typeof operation !== "string" || !Object.hasOwn(OPERATIONS, operation)) return undefined;
  const id = operation as OperationId;
  return { ...OPERATIONS[id], id };
}
