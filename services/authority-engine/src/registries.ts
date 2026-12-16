import type { ToolFacts } from "./types.ts";
export interface ProtectedIdentity {
  upn: string;
  objectId: string;
}
export interface TestDevice {
  managedDeviceId: string;
  deviceName: string;
  ownerObjectId: string;
}
export interface ProtectedIdentityRegistry {
  /** Exact string match against upn or objectId. */
  isProtected(ref: string): boolean;
}
export interface TestDeviceRegistry {
  get(managedDeviceId: string): TestDevice | undefined;
}
export interface OwnedDeviceSource {
  /** Devices already returned for the ticket owner in this session. */
  has(sessionId: string, managedDeviceId: string): boolean;
}
export interface ApprovalOwnershipSource {
  belongsToSession(approvalId: string, sessionId: string): boolean;
}
export interface SessionQuarantineSource {
  isQuarantined(sessionId: string): boolean;
}
export interface SessionCapabilityStore {
  get(sessionId: string): string[];
}
export type ToolFactsProvider = (toolId: string, presentedDefinitionHash: string | undefined) => ToolFacts;
export const failClosedToolFacts: ToolFactsProvider = () => ({
  isApproved: false,
  integrityMatch: false,
  isQuarantined: false,
  isCanary: false,
});
export interface RegistryData {
  protectedIdentities: ProtectedIdentity[];
  testDevices: TestDevice[];
}
export function protectedIdentityRegistry(items: ProtectedIdentity[]): ProtectedIdentityRegistry {
  const refs = new Set<string>();
  for (const i of items) {
    refs.add(i.upn);
    refs.add(i.objectId);
  }
  return { isProtected: (ref) => refs.has(ref) };
}
export function testDeviceRegistry(items: TestDevice[]): TestDeviceRegistry {
  const map = new Map(items.map((d) => [d.managedDeviceId, { ...d }]));
  return { get: (id) => map.get(id) };
}
export function ownedDeviceSource(entries: Record<string, string[]> = {}): OwnedDeviceSource {
  return { has: (s, d) => Object.hasOwn(entries, s) && entries[s]!.includes(d) };
}
export function approvalOwnershipSource(entries: Record<string, string> = {}): ApprovalOwnershipSource {
  return { belongsToSession: (a, s) => Object.hasOwn(entries, a) && entries[a] === s };
}
export function sessionQuarantineSource(quarantined: string[] = []): SessionQuarantineSource {
  const set = new Set(quarantined);
  return { isQuarantined: (s) => set.has(s) };
}
export function sessionCapabilityStore(entries: Record<string, string[]> = {}): SessionCapabilityStore {
  return { get: (s) => (Object.hasOwn(entries, s) ? [...entries[s]!] : []) };
}
