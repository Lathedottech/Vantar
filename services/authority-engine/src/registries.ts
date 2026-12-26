import type { ToolFacts } from "./types.ts";
export interface ProtectedIdentity {
  upn: string;
  objectId: string;
  tenantId?: string;
}
/** A known user (ticket owners and others) with the tenant it belongs to. */
export interface UserRecord {
  upn: string;
  objectId: string;
  tenantId: string;
}
export interface UserRegistry {
  /** Exact string match against upn or objectId. Returns the registered tenant id. */
  tenantOf(ref: string): string | undefined;
}
/** Server-held agent registration (D-071). */
export interface AgentRecord {
  agentId: string;
  tenantId: string;
}
export interface AgentRegistry {
  tenantOf(agentId: string): string | undefined;
}
export interface TestDevice {
  managedDeviceId: string;
  deviceName: string;
  ownerObjectId: string;
  tenantId?: string;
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
  users: UserRecord[];
  agents: AgentRecord[];
  protectedIdentities: ProtectedIdentity[];
  testDevices: TestDevice[];
}
export function userRegistry(items: UserRecord[]): UserRegistry {
  const map = new Map<string, string>();
  for (const u of items) {
    map.set(u.upn, u.tenantId);
    map.set(u.objectId, u.tenantId);
  }
  return { tenantOf: (ref) => map.get(ref) };
}
export function agentRegistry(items: AgentRecord[]): AgentRegistry {
  const map = new Map(items.map((a) => [a.agentId, a.tenantId]));
  return { tenantOf: (id) => map.get(id) };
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
