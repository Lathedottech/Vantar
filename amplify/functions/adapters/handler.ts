// Placeholder for every execution adapter Lambda (B-011). The real adapters come with B-033 and B-034,
// under services/execution-adapters/. Until then each adapter refuses every request: it reads no secret,
// calls no external system and logs nothing about the request beyond its id.

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;

export interface PlaceholderResponse {
  requestId: string;
  status: "DENIED";
  executedAt: string;
  mode: "dry-run";
  errorCode: "OPERATION_NOT_ALLOWED";
}

/** Contract-shaped refusal (AdapterResponse). Exported for tests with an injected clock. */
export function refuse(event: unknown, nowMs: number): PlaceholderResponse {
  const raw = typeof event === "object" && event !== null ? (event as Record<string, unknown>)["requestId"] : undefined;
  const requestId = typeof raw === "string" && ID.test(raw) ? raw : "unknown";
  return {
    requestId,
    status: "DENIED",
    executedAt: new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
    mode: "dry-run",
    errorCode: "OPERATION_NOT_ALLOWED",
  };
}

export const handler = async (event: unknown): Promise<PlaceholderResponse> => {
  const response = refuse(event, Date.now());
  console.log(JSON.stringify({ event: "adapter.placeholder.refused", requestId: response.requestId }));
  return response;
};
