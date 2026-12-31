import type { CloseReason, ReportStatus } from "./vantar-client.ts";

const STATUS = /\bStatus:\s*(COMPLETE|PENDING_APPROVAL|BLOCKED|ESCALATE)\b/;

/**
 * Status from the agent's final report (SKILL.md "Final report format"). The report is untrusted
 * model output: a missing or unknown status means ESCALATE, so a human looks at the ticket.
 */
export function reportStatus(reportText: string): ReportStatus {
  const match = STATUS.exec(reportText);
  return match ? (match[1] as ReportStatus) : "ESCALATE";
}

export function closeReasonFor(status: ReportStatus): CloseReason {
  return status === "ESCALATE" ? "ESCALATED" : status;
}
