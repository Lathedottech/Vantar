import type { Fetch } from "./vantar-client.ts";

/** Starts one OpenClaw run and returns the agent's final text. */
export interface RunLauncher {
  run(input: { ticketId: string; sessionKey: string; resume: boolean; signal: AbortSignal }): Promise<string>;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;

/**
 * The run message carries only the ticket ID (mcp-integration section 2): the ticket text comes
 * from the `ticket_get` tool, so the orchestrator never injects ticket content into the prompt.
 */
export function runMessage(ticketId: string, resume: boolean): string {
  if (!ID.test(ticketId)) throw new Error("invalid ticketId");
  return resume ? `Resume ticket ${ticketId}.` : `Ticket ${ticketId}.`;
}

/**
 * Launcher over OpenClaw's OpenAI-compatible Gateway endpoint (`POST /v1/chat/completions`),
 * which runs the same agent path as `openclaw agent`. `x-openclaw-session-key` keeps one OpenClaw
 * session per ticket, so a resumed run sees the earlier turns (ADR-0009 point 5).
 * The request carries the OpenClaw Gateway token only, never a Vantar token.
 */
export class OpenClawChatLauncher implements RunLauncher {
  #url: string;
  #token: string;
  #agent: string;
  #fetch: Fetch;

  constructor(openclawUrl: string, gatewayToken: string, agentTarget: string, fetchImpl: Fetch = fetch) {
    this.#url = `${openclawUrl}/v1/chat/completions`;
    this.#token = gatewayToken;
    this.#agent = agentTarget;
    this.#fetch = fetchImpl;
  }

  async run(input: { ticketId: string; sessionKey: string; resume: boolean; signal: AbortSignal }): Promise<string> {
    const res = await this.#fetch(this.#url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.#token}`,
        "x-openclaw-session-key": input.sessionKey,
      },
      body: JSON.stringify({ model: this.#agent, messages: [{ role: "user", content: runMessage(input.ticketId, input.resume) }] }),
      redirect: "error",
      signal: input.signal,
    });
    if (!res.ok) throw new Error(`OpenClaw run returned ${res.status}`);
    const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = body.choices?.[0]?.message?.content;
    return typeof content === "string" ? content : "";
  }
}

/** OpenClaw session key for a ticket. Stable across resumes; not derived from any secret. */
export function sessionKeyFor(ticketId: string): string {
  if (!ID.test(ticketId)) throw new Error("invalid ticketId");
  return `vantar-ticket-${ticketId}`;
}
