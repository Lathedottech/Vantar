import type { TicketRecord, TicketSource } from "./types.ts";

export class FixtureTicketSource implements TicketSource {
  #tickets: TicketRecord[];
  constructor(tickets: TicketRecord[]) {
    this.#tickets = tickets.map((t) => structuredClone(t));
  }
  listAssigned(agentId: string): TicketRecord[] {
    return this.#tickets.filter((t) => t.assignedAgentId === agentId).map((t) => structuredClone(t));
  }
}
