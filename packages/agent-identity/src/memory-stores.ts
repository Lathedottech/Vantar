import type { AgentRecord, AgentStore, SessionRecord, SessionStore } from "./types.ts";

export class InMemoryAgentStore implements AgentStore {
  #items = new Map<string, AgentRecord>();
  get(agentId: string): AgentRecord | undefined {
    const r = this.#items.get(agentId);
    return r ? { ...r } : undefined;
  }
  put(record: AgentRecord): void {
    this.#items.set(record.agentId, { ...record });
  }
  list(): AgentRecord[] {
    return [...this.#items.values()].map((r) => ({ ...r }));
  }
}

export class InMemorySessionStore implements SessionStore {
  #items = new Map<string, SessionRecord>();
  get(sessionId: string): SessionRecord | undefined {
    const r = this.#items.get(sessionId);
    return r ? structuredClone(r) : undefined;
  }
  put(record: SessionRecord): void {
    this.#items.set(record.sessionId, structuredClone(record));
  }
  list(): SessionRecord[] {
    return [...this.#items.values()].map((r) => structuredClone(r));
  }
}
