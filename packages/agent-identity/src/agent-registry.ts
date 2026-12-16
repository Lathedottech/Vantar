import { AGENT_TOKEN_PREFIX, hashesEqual, hashToken, isWellFormedToken, newToken } from "./tokens.ts";
import type { AgentRecord, AgentStore, Deps } from "./types.ts";

export class AgentRegistry {
  #store: AgentStore;
  #deps: Deps;

  constructor(store: AgentStore, deps: Deps) {
    this.#store = store;
    this.#deps = deps;
  }

  registerAgent(agentId: string): void {
    if (this.#store.get(agentId)) throw new Error("agent already registered");
    this.#store.put({ agentId, status: "ACTIVE", tokenHash: null });
  }

  setStatus(agentId: string, status: "ACTIVE" | "DISABLED"): void {
    const r = this.#store.get(agentId);
    if (!r) throw new Error("unknown agent");
    this.#store.put({ ...r, status });
  }

  /** Returns the plain token once. Only its SHA-256 hash is stored. Replaces any earlier token. */
  issueAgentToken(agentId: string): string {
    const r = this.#store.get(agentId);
    if (!r) throw new Error("unknown agent");
    const token = newToken(AGENT_TOKEN_PREFIX, this.#deps);
    this.#store.put({ ...r, tokenHash: hashToken(token) });
    return token;
  }

  revokeAgentToken(agentId: string): void {
    const r = this.#store.get(agentId);
    if (!r) throw new Error("unknown agent");
    this.#store.put({ ...r, tokenHash: null });
  }

  /** Returns the agent record for a valid token of an ACTIVE agent, else null. Never throws. */
  authenticate(token: unknown): AgentRecord | null {
    try {
      if (!isWellFormedToken(token, AGENT_TOKEN_PREFIX)) return null;
      const presented = hashToken(token);
      let match: AgentRecord | null = null;
      for (const r of this.#store.list()) {
        if (r.tokenHash !== null && hashesEqual(r.tokenHash, presented)) match = r;
      }
      return match && match.status === "ACTIVE" ? match : null;
    } catch {
      return null;
    }
  }

  get(agentId: string): AgentRecord | undefined {
    return this.#store.get(agentId);
  }
}
