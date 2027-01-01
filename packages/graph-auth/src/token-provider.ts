import { createHash, createSign, randomBytes, randomUUID } from "node:crypto";
import type { Clock } from "../../grants/src/index.ts";
import type { CredentialProvider, GraphEndpoints, FetchLike, GraphCertificate, LogEvent, AdapterErrorCode } from "./types.ts";

const SAFETY_MARGIN_MS = 60_000;
const ASSERTION_TTL_SECONDS = 540;
const BACKDATE_SECONDS = 60;
const GRAPH_APP_ID = "00000003-0000-0000-c000-000000000000";
const MAX_TOKEN_RESPONSE_BYTES = 64 * 1024;

/** Carries a code and a fixed reason only. The message never contains upstream or secret content. */
export class GraphAuthError extends Error {
  readonly errorCode: AdapterErrorCode;
  readonly reason: string;
  constructor(errorCode: AdapterErrorCode, reason: string) {
    super(`graph-auth: ${reason}`);
    this.name = "GraphAuthError";
    this.errorCode = errorCode;
    this.reason = reason;
  }
}

export interface TokenProviderOptions {
  readonly tenantId: string;
  readonly clientId: string;
  readonly credentials: CredentialProvider;
  readonly clock: Clock;
  readonly fetch: FetchLike;
  readonly random?: (bytes: number) => Uint8Array;
  readonly log?: (event: LogEvent) => void;
  readonly endpoints: GraphEndpoints;
  readonly timeoutMs: number;
}

export interface TokenProvider {
  /** Returns a cached or fresh access token whose `tid` equals the configured tenant. */
  getToken(): Promise<string>;
  /** Replaces `stale` once. If another caller already refreshed, returns the newer token. */
  refresh(stale: string): Promise<string>;
}

const b64u = (b: Uint8Array | Buffer | string): string => Buffer.from(b as Uint8Array).toString("base64url");

export function isLoopbackHttp(u: URL): boolean {
  return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]");
}

function thumbprints(cert: GraphCertificate): { s256: string; s1?: string } {
  let der: Buffer | undefined;
  if (cert.certificatePem !== undefined) {
    const body = cert.certificatePem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
    if (body.length > 0) der = Buffer.from(body, "base64");
  }
  let s256: string | undefined;
  const given = cert.thumbprintSha256;
  if (given !== undefined) {
    if (/^[0-9a-fA-F]{64}$/.test(given)) s256 = Buffer.from(given, "hex").toString("base64url");
    else if (/^[A-Za-z0-9_-]{43}$/.test(given)) s256 = given;
    else throw new GraphAuthError("INTERNAL", "BAD_THUMBPRINT");
    if (der !== undefined && der.length > 0 && createHash("sha256").update(der).digest("base64url") !== s256) {
      throw new GraphAuthError("INTERNAL", "THUMBPRINT_MISMATCH");
    }
  } else if (der !== undefined && der.length > 0) {
    s256 = createHash("sha256").update(der).digest("base64url");
  }
  if (s256 === undefined) throw new GraphAuthError("INTERNAL", "NO_THUMBPRINT");
  const s1 = der !== undefined && der.length > 0 ? createHash("sha1").update(der).digest("base64url") : undefined;
  return s1 === undefined ? { s256 } : { s256, s1 };
}

/** RS256 client assertion per the Microsoft identity platform certificate credential format. */
export function buildClientAssertion(args: {
  readonly tenantId: string;
  readonly clientId: string;
  readonly cert: GraphCertificate;
  readonly audienceBaseUrl: string;
  readonly nowMs: number;
  readonly jti: string;
}): string {
  const t = thumbprints(args.cert);
  const header: Record<string, string> = { alg: "RS256", typ: "JWT", "x5t#S256": t.s256 };
  if (t.s1 !== undefined) header["x5t"] = t.s1;
  const nowSec = Math.floor(args.nowMs / 1000);
  const iat = nowSec - BACKDATE_SECONDS;
  const payload = {
    aud: `${args.audienceBaseUrl.replace(/\/$/, "")}/${args.tenantId}/oauth2/v2.0/token`,
    iss: args.clientId,
    sub: args.clientId,
    jti: args.jti,
    nbf: iat,
    iat,
    exp: nowSec + ASSERTION_TTL_SECONDS,
  };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  try {
    const sig = createSign("RSA-SHA256").update(input).sign(args.cert.privateKeyPem);
    return `${input}.${b64u(sig)}`;
  } catch {
    // Do not forward the crypto error text.
    throw new GraphAuthError("INTERNAL", "SIGN_FAILED");
  }
}

/** Decodes the payload for sanity checks only. The signature is not verified. */
function readPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const p: unknown = JSON.parse(Buffer.from(parts[1] as string, "base64url").toString("utf8"));
    if (typeof p === "object" && p !== null && !Array.isArray(p)) return p as Record<string, unknown>;
  } catch {
    return null;
  }
  return null;
}
/** Reads only `tid`. The token arrived over TLS from the token endpoint; nothing else in it is trusted. */
export function readTid(token: string): string | null {
  const p = readPayload(token);
  return p !== null && typeof p["tid"] === "string" ? p["tid"] : null;
}
/** Returns null when the claims are acceptable, otherwise a fixed reason. Missing or malformed tid fails closed. */
export function checkTokenClaims(
  token: string,
  expected: { readonly tenantId: string; readonly clientId: string; readonly audiences: readonly string[] },
): "TENANT_MISMATCH" | "TOKEN_CLAIMS_REJECTED" | null {
  const p = readPayload(token);
  const tid = p === null ? undefined : p["tid"];
  if (p === null || typeof tid !== "string" || tid.toLowerCase() !== expected.tenantId.toLowerCase()) return "TENANT_MISMATCH";
  if (p["idtyp"] !== undefined && p["idtyp"] !== "app") return "TOKEN_CLAIMS_REJECTED";
  for (const name of ["appid", "azp"]) {
    const v = p[name];
    if (v !== undefined && (typeof v !== "string" || v.toLowerCase() !== expected.clientId.toLowerCase())) return "TOKEN_CLAIMS_REJECTED";
  }
  const aud = p["aud"];
  if (aud !== undefined && (typeof aud !== "string" || !expected.audiences.some((a) => a.toLowerCase() === aud.toLowerCase()))) {
    return "TOKEN_CLAIMS_REJECTED";
  }
  return null;
}

export async function readBoundedText(res: Response, maxBytes: number): Promise<string | null> {
  const len = res.headers.get("content-length");
  if (len !== null && Number(len) > maxBytes) return null;
  if (res.body === null) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    total += r.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(r.value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createTokenProvider(o: TokenProviderOptions): TokenProvider {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(o.tenantId)) throw new GraphAuthError("INTERNAL", "BAD_TENANT_CONFIG");
  if (!/^[A-Za-z0-9-]{1,64}$/.test(o.clientId)) throw new GraphAuthError("INTERNAL", "BAD_CLIENT_CONFIG");
  const base = new URL(o.endpoints.authorityBaseUrl);
  if (base.protocol !== "https:" && !isLoopbackHttp(base)) throw new GraphAuthError("INTERNAL", "BAD_AUTHORITY_CONFIG");
  const tokenUrl = `${base.origin}/${o.tenantId}/oauth2/v2.0/token`;
  const graphOrigin = new URL(o.endpoints.graphBaseUrl).origin;
  const audiences = [graphOrigin, `${graphOrigin}/`, GRAPH_APP_ID, ...(o.endpoints.graphAudiences ?? [])];
  const rand = o.random ?? ((n: number) => randomBytes(n));
  let cached: { token: string; expiresAtMs: number } | undefined;
  let inflight: Promise<string> | undefined;

  async function acquire(): Promise<string> {
    const cert = await o.credentials.getCertificate().catch(() => {
      throw new GraphAuthError("INTERNAL", "CREDENTIAL_UNAVAILABLE");
    });
    const jti = o.random === undefined ? randomUUID() : Buffer.from(rand(16)).toString("hex");
    const assertion = buildClientAssertion({ tenantId: o.tenantId, clientId: o.clientId, cert, nowMs: o.clock.now(), jti, audienceBaseUrl: o.endpoints.assertionAudienceBaseUrl ?? o.endpoints.authorityBaseUrl });
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: o.clientId,
      scope: o.endpoints.scope,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: assertion,
    });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs);
    let status: number;
    let text: string | null;
    try {
      const res = await o.fetch(tokenUrl, {
        method: "POST",
        redirect: "manual",
        signal: ctl.signal,
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: body.toString(),
      });
      status = res.status;
      // Bounded on every status so an error body cannot be streamed without limit.
      text = await readBoundedText(res, MAX_TOKEN_RESPONSE_BYTES);
    } catch {
      o.log?.({ level: "warn", code: "TOKEN_REQUEST_FAILED" });
      throw new GraphAuthError("UPSTREAM_UNAVAILABLE", "TOKEN_ENDPOINT_UNREACHABLE");
    } finally {
      clearTimeout(timer);
    }
    if (status !== 200) {
      o.log?.({ level: "warn", code: "TOKEN_REQUEST_REJECTED", httpStatus: status });
      throw new GraphAuthError(status >= 500 || status === 429 ? "UPSTREAM_UNAVAILABLE" : "PERMISSION_MISSING", "TOKEN_REQUEST_REJECTED");
    }
    let parsed: unknown;
    try {
      parsed = text === null ? undefined : JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (typeof parsed !== "object" || parsed === null) throw new GraphAuthError("INVALID_RESPONSE", "TOKEN_RESPONSE_INVALID");
    const r = parsed as Record<string, unknown>;
    const token = r["access_token"];
    const ttl = r["expires_in"];
    const type = r["token_type"];
    if (typeof token !== "string" || token.length === 0 || typeof type !== "string" || type.toLowerCase() !== "bearer") {
      throw new GraphAuthError("INVALID_RESPONSE", "TOKEN_RESPONSE_INVALID");
    }
    const ttlSeconds = typeof ttl === "number" ? ttl : typeof ttl === "string" ? Number(ttl) : NaN;
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) throw new GraphAuthError("INVALID_RESPONSE", "TOKEN_RESPONSE_INVALID");
    // Tenant check (D-071): reject before the token is cached or returned.
    const claimFailure = checkTokenClaims(token, { tenantId: o.tenantId, clientId: o.clientId, audiences });
    if (claimFailure !== null) {
      o.log?.({ level: "error", code: claimFailure });
      throw new GraphAuthError("PERMISSION_MISSING", claimFailure);
    }
    const expiresAtMs = o.clock.now() + ttlSeconds * 1000 - SAFETY_MARGIN_MS;
    cached = expiresAtMs > o.clock.now() ? { token, expiresAtMs } : undefined;
    return token;
  }

  function single(): Promise<string> {
    if (inflight === undefined) {
      inflight = acquire().finally(() => {
        inflight = undefined;
      });
    }
    return inflight;
  }

  return {
    getToken() {
      if (cached !== undefined && o.clock.now() < cached.expiresAtMs) return Promise.resolve(cached.token);
      return single();
    },
    refresh(stale) {
      if (cached !== undefined && cached.token !== stale && o.clock.now() < cached.expiresAtMs) {
        return Promise.resolve(cached.token);
      }
      cached = undefined;
      return single();
    },
  };
}

