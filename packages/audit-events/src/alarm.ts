// AUDIT_GAP alarm signal (B-013). The gateway calls onAlarm("AUDIT_GAP", requestId) when an event it must
// keep (execution.outcome, the approval-failure marker) could not be written after the action may have run.
// This turns the call into one CloudWatch Embedded Metric Format line: metric Vantar/AuditGap = 1.
// The CloudWatch alarm on that metric is B-015. The line holds the request id only, never payload data.

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;

export const AUDIT_GAP_NAMESPACE = "Vantar";
export const AUDIT_GAP_METRIC = "AuditGap";

export function auditGapLine(requestId: string, nowMs: number): string {
  return JSON.stringify({
    _aws: {
      Timestamp: nowMs,
      CloudWatchMetrics: [{ Namespace: AUDIT_GAP_NAMESPACE, Dimensions: [["Alarm"]], Metrics: [{ Name: AUDIT_GAP_METRIC, Unit: "Count" }] }],
    },
    Alarm: "AUDIT_GAP",
    [AUDIT_GAP_METRIC]: 1,
    requestId: ID.test(requestId) ? requestId : "invalid",
  });
}

/** An onAlarm hook for the gateway. It never throws, so an alarm can never change a decision. */
export function createAlarmHook(deps: { write: (line: string) => void; clock: { now(): number } }) {
  return (code: "AUDIT_GAP", requestId: string): void => {
    try {
      if (code === "AUDIT_GAP") deps.write(auditGapLine(requestId, deps.clock.now()));
    } catch {
      // Logging failed. The gateway result must not change.
    }
  };
}
