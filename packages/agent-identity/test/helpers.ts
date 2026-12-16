import { AgentRegistry } from "../src/agent-registry.ts";
import { FixtureTicketSource } from "../src/fixture-ticket-source.ts";
import { InMemoryAgentStore, InMemorySessionStore } from "../src/memory-stores.ts";
import { SessionService } from "../src/session-service.ts";
import type { Deps, TicketRecord } from "../src/types.ts";

export function makeDeps() {
  let t = Date.UTC(2026, 11, 15, 12, 0, 0);
  let counter = 0;
  let seed = 0;
  const deps: Deps = {
    clock: { now: () => t },
    random: { bytes: (n) => Uint8Array.from({ length: n }, (_, i) => (++seed * 31 + i * 7) % 256) },
    ids: { next: (p) => `${p}-${++counter}` },
  };
  return { deps, advance: (ms: number) => void (t += ms) };
}

export function ticket(id: string, agent: string, upn: string, status: TicketRecord["status"] = "OPEN"): TicketRecord {
  return {
    ticketId: id,
    requester: { upn, objectId: `oid-${id}` },
    subject: "MFA reset",
    body: "please help",
    assignedAgentId: agent,
    status,
    createdAt: "2026-12-15T11:00:00Z",
  };
}

export function setup(tickets?: TicketRecord[], ttl?: number) {
  const list = tickets ?? [ticket("T-1", "agent-a", "alice@example.test"), ticket("T-2", "agent-a", "bob@example.test")];
  const { deps, advance } = makeDeps();
  const agentStore = new InMemoryAgentStore();
  const sessionStore = new InMemorySessionStore();
  const agents = new AgentRegistry(agentStore, deps);
  agents.registerAgent("agent-a");
  agents.registerAgent("agent-b");
  const service = new SessionService(agents, sessionStore, new FixtureTicketSource(list), deps, ttl === undefined ? {} : { sessionTtlSeconds: ttl });
  return { deps, advance, agentStore, sessionStore, agents, service };
}
