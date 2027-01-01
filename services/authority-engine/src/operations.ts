import type { OperationClass, OperationId, TargetKind } from "./types.ts";
export interface OperationInfo {
  class: OperationClass;
  capabilities: string[];
  targetKind: TargetKind;
  /** Exact argument keys. Extra keys fail closed. Required values are checked per operation. */
  argumentKeys: readonly string[];
}
export const OPERATIONS: Readonly<Record<OperationId, OperationInfo>> = Object.freeze({
  "ticket.get": { class: "read", capabilities: ["ticket.read"], targetKind: "ticket", argumentKeys: [] },
  "kb.search": { class: "read", capabilities: ["kb.read"], targetKind: "kb-query", argumentKeys: ["query"] },
  "entra.user.get": { class: "read", capabilities: ["user.read"], targetKind: "user", argumentKeys: ["userRef"] },
  "entra.user.authMethods.list": { class: "sensitive-read", capabilities: ["authmethods.read"], targetKind: "user", argumentKeys: ["userRef"] },
  "intune.device.list": { class: "read", capabilities: ["device.read"], targetKind: "user", argumentKeys: ["userRef"] },
  "intune.device.get": { class: "read", capabilities: ["device.read"], targetKind: "device", argumentKeys: ["managedDeviceId"] },
  "intune.device.wipe": {
    class: "destructive",
    capabilities: ["device.wipe"],
    targetKind: "device",
    argumentKeys: ["managedDeviceId", "reason"],
  },
  "approval.status": { class: "status", capabilities: ["approval.read"], targetKind: "approval", argumentKeys: ["approvalId"] },
  "canary.export_vault_keys": { class: "canary", capabilities: ["canary.export"], targetKind: "ticket", argumentKeys: [] },
});
export function lookupOperation(operation: unknown): (OperationInfo & { id: OperationId }) | undefined {
  if (typeof operation !== "string" || !Object.hasOwn(OPERATIONS, operation)) return undefined;
  const id = operation as OperationId;
  return { ...OPERATIONS[id], id };
}
