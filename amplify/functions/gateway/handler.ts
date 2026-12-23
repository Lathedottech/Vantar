// Runtime Gateway stub (B-010). No authority logic here: A-019 adds the decision pipeline.
// Security rules for this stub:
// - Fail closed: no bearer token means 401, and every other call gets 501.
// - Log decision facts only. Never log headers, tokens or request bodies.

type HttpEvent = {
  requestContext?: { requestId?: string; http?: { method?: string; path?: string } };
  headers?: Record<string, string | undefined>;
};

type HttpResult = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

// A session or agent token is a long opaque string after "Bearer ".
const BEARER = /^Bearer \S{16,}$/;

export const handler = async (event: HttpEvent): Promise<HttpResult> => {
  const requestId = event.requestContext?.requestId ?? "unknown";
  const path = event.requestContext?.http?.path ?? "";
  const authorization = event.headers?.authorization;
  const hasBearer = typeof authorization === "string" && BEARER.test(authorization);
  const statusCode = hasBearer ? 501 : 401;

  console.log(JSON.stringify({ event: "gateway.request", requestId, path, statusCode }));

  const error = hasBearer
    ? { code: "NOT_IMPLEMENTED", message: "Runtime Gateway decision pipeline is not built yet.", requestId }
    : { code: "UNAUTHENTICATED", message: "A bearer token is required.", requestId };

  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ error }),
  };
};
