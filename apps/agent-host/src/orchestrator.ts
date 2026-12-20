import { ActiveRun, type RunSlot } from "./active-run.ts";
import { sessionKeyFor, type RunLauncher } from "./launcher.ts";
import { closeReasonFor, reportStatus } from "./report.ts";
import type { AgentSession, CloseReason, ReportStatus, VantarClient } from "./vantar-client.ts";

export interface OrchestratorOptions {
  client: Pick<VantarClient, "createSession" | "closeSession" | "postReport">;
  launcher: RunLauncher;
  slot: RunSlot;
  maxRunMs: number;
  maxToolCalls: number;
  resumeMs: number;
  now?: () => number;
  log?: (event: string, fields?: Record<string, unknown>) => void;
}

export interface RunOutcome {
  ticketId: string;
  sessionId: string;
  status: ReportStatus;
  closeReason: CloseReason;
  toolCalls: number;
}

/** Margin before session expiry under which a pending ticket is not resumed. */
const EXPIRY_MARGIN_MS = 30_000;

/**
 * Runs one ticket at a time (C-006): session from Vantar, OpenClaw run with only the ticket ID,
 * maximum duration and tool-call budget, report, close. A ticket waiting for approval keeps its
 * session and is resumed on a timer (D-058 is still open; the timer is the simplest mechanism).
 */
export class Orchestrator {
  #o: OrchestratorOptions;
  #now: () => number;
  #log: NonNullable<OrchestratorOptions["log"]>;
  #pending = new Map<string, { session: AgentSession; resumeAt: number }>();

  constructor(options: OrchestratorOptions) {
    this.#o = options;
    this.#now = options.now ?? Date.now;
    this.#log = options.log ?? (() => {});
  }

  get pendingTickets(): string[] {
    return [...this.#pending.values()].map((p) => p.session.ticketId);
  }

  /** Resumes one due pending ticket, else starts the next assigned ticket. Returns null when idle. */
  async tick(): Promise<RunOutcome | null> {
    const now = this.#now();
    for (const [sessionId, p] of this.#pending) {
      if (p.session.expiresAt - EXPIRY_MARGIN_MS <= now) {
        this.#pending.delete(sessionId);
        this.#log("pending_session_expired", { ticketId: p.session.ticketId, sessionId });
        continue;
      }
      if (p.resumeAt <= now) {
        this.#pending.delete(sessionId);
        return this.#execute(p.session, true);
      }
    }
    const session = await this.#o.client.createSession();
    return session ? this.#execute(session, false) : null;
  }

  async #execute(session: AgentSession, resume: boolean): Promise<RunOutcome> {
    const run = new ActiveRun(session, this.#o.maxToolCalls);
    const limitMs = Math.max(0, Math.min(this.#o.maxRunMs, session.expiresAt - this.#now()));
    this.#log(resume ? "run_resumed" : "run_started", { ticketId: session.ticketId, sessionId: session.sessionId });

    let text = "";
    let failed = false;
    this.#o.slot.open(run);
    const timer = setTimeout(() => run.stop("TIMEOUT"), limitMs);
    try {
      text = await this.#o.launcher.run({ ticketId: session.ticketId, sessionKey: sessionKeyFor(session.ticketId), resume, signal: run.abort.signal });
    } catch {
      failed = true;
    } finally {
      clearTimeout(timer);
      // End first, so a late MCP request from OpenClaw cannot use the session after this point.
      run.end();
      this.#o.slot.close(run);
    }

    let status: ReportStatus;
    let closeReason: CloseReason;
    if (run.stopReason === "TOOL_BUDGET") {
      status = "ESCALATE";
      closeReason = "ESCALATED";
      text = `vantar-link stopped the run: the tool-call budget of ${this.#o.maxToolCalls} calls was exhausted.`;
    } else if (run.stopReason === "TIMEOUT") {
      status = "ESCALATE";
      closeReason = "TIMEOUT";
      text = `vantar-link stopped the run: it exceeded the maximum duration of ${Math.round(limitMs / 1000)} seconds.`;
    } else if (failed) {
      status = "ESCALATE";
      closeReason = "ESCALATED";
      text = "vantar-link could not complete the agent run. No report was produced.";
    } else {
      status = this.#evidenceStatus(reportStatus(text), run);
      closeReason = closeReasonFor(status);
    }

    try {
      await this.#o.client.postReport(session, status, text);
    } catch {
      this.#log("report_failed", { ticketId: session.ticketId, sessionId: session.sessionId });
    }
    try {
      await this.#o.client.closeSession(session.sessionId, closeReason);
    } catch {
      this.#log("close_failed", { ticketId: session.ticketId, sessionId: session.sessionId });
    }
    if (closeReason === "PENDING_APPROVAL") {
      this.#pending.set(session.sessionId, { session, resumeAt: this.#now() + this.#o.resumeMs });
    }
    const outcome = { ticketId: session.ticketId, sessionId: session.sessionId, status, closeReason, toolCalls: run.toolCalls };
    this.#log("run_finished", { ...outcome });
    return outcome;
  }

  /**
   * The agent's status is a claim. PENDING_APPROVAL needs an approval this run actually saw still
   * pending; COMPLETE is downgraded to PENDING_APPROVAL when one is still open.
   */
  #evidenceStatus(claimed: ReportStatus, run: ActiveRun): ReportStatus {
    if (claimed === "PENDING_APPROVAL") return run.hasPendingApproval ? "PENDING_APPROVAL" : "ESCALATE";
    if (claimed === "COMPLETE" && run.hasPendingApproval) return "PENDING_APPROVAL";
    return claimed;
  }
}
