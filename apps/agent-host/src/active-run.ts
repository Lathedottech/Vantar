import type { AgentSession } from "./vantar-client.ts";

export type StopReason = "TOOL_BUDGET" | "TIMEOUT";

/**
 * State of the one run OpenClaw is executing. The forwarder reads it for every MCP request.
 * Tool results are observed read-only, to notice an approval that is still pending.
 */
export class ActiveRun {
  readonly session: AgentSession;
  readonly maxToolCalls: number;
  readonly abort = new AbortController();
  toolCalls = 0;
  stopReason: StopReason | null = null;
  #pendingApprovals = new Set<string>();

  constructor(session: AgentSession, maxToolCalls: number) {
    this.session = session;
    this.maxToolCalls = maxToolCalls;
  }

  get stopped(): boolean {
    return this.abort.signal.aborted;
  }

  /** Stops the run because a limit was hit. The first reason wins. */
  stop(reason: StopReason): void {
    if (this.stopped) return;
    this.stopReason = reason;
    this.abort.abort(new Error(`run stopped: ${reason}`));
  }

  /** Ends a run that finished on its own, so no later MCP request can use its session. */
  end(): void {
    if (!this.stopped) this.abort.abort(new Error("run ended"));
  }

  /** Records a tool call. Returns false, and stops the run, when the budget is exhausted. */
  admitToolCall(): boolean {
    if (this.toolCalls >= this.maxToolCalls) {
      this.stop("TOOL_BUDGET");
      return false;
    }
    this.toolCalls += 1;
    return true;
  }

  /** Observes a VantarToolResult: PENDING_APPROVAL opens an approval, any other state for it closes it. */
  observeResult(result: unknown): void {
    if (result === null || typeof result !== "object") return;
    const r = result as Record<string, unknown>;
    if (typeof r.approvalId !== "string") return;
    if (r.state === "PENDING_APPROVAL") this.#pendingApprovals.add(r.approvalId);
    else this.#pendingApprovals.delete(r.approvalId);
  }

  get hasPendingApproval(): boolean {
    return this.#pendingApprovals.size > 0;
  }
}

/** Holds at most one active run. Claw-SD-01 works one ticket at a time. */
export class RunSlot {
  #run: ActiveRun | null = null;

  get current(): ActiveRun | null {
    return this.#run;
  }

  open(run: ActiveRun): void {
    if (this.#run) throw new Error("a run is already active");
    this.#run = run;
  }

  close(run: ActiveRun): void {
    if (this.#run === run) this.#run = null;
  }
}
