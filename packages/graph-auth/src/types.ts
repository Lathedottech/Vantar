import type { ExpectedBinding, Grant, OperationId, Signer, Clock, UsedGrantStore } from "../../grants/src/index.ts";

/** Exactly the values of AdapterErrorCode in packages/contracts/schemas/vantar-contracts.schema.json. */
export type AdapterErrorCode =
  | "GRANT_INVALID"
  | "OPERATION_NOT_ALLOWED"
  | "TARGET_MISMATCH"
  | "PRECONDITION_FAILED"
  | "TARGET_NOT_FOUND"
  | "PERMISSION_MISSING"
  | "THROTTLED"
  | "UPSTREAM_UNAVAILABLE"
  | "TIMEOUT_OUTCOME_UNKNOWN"
  | "INVALID_RESPONSE"
  | "INTERNAL";

/** Loaded from Secrets Manager by the caller. Never log or serialize this. */
export interface GraphCertificate {
  readonly privateKeyPem: string;
  /** Public certificate PEM. Used to derive x5t#S256 and x5t when `thumbprintSha256` is absent. */
  readonly certificatePem?: string;
  /** SHA-256 of the certificate DER: hex (64 chars) or base64url (43 chars). */
  readonly thumbprintSha256?: string;
}

/**
 * Interface only. Production reads the secret JSON {privateKeyPem, certificatePem, thumbprintSha256}
 * from AWS Secrets Manager (for example `vantar/dev/entra-reader/certificate`) by ARN. Not implemented here.
 */
export interface CredentialProvider {
  getCertificate(): Promise<GraphCertificate>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Safe, fixed-vocabulary log event. Never carries tokens, URLs, headers or argument values. */
export interface LogEvent {
  readonly level: "info" | "warn" | "error";
  readonly code: string;
  readonly httpStatus?: number;
  readonly attempt?: number;
}

/**
 * Hosts are supplied by the adapter that owns the Microsoft integration (forbidden-path rule FP-01
 * keeps host names out of this package). Production values are listed in the README.
 * http is accepted only for loopback hosts (tests).
 */
export interface GraphEndpoints {
  /** Origin of the Graph API. Requests are limited to this origin. */
  readonly graphBaseUrl: string;
  /** Origin that serves `/{tenantId}/oauth2/v2.0/token`. */
  readonly authorityBaseUrl: string;
  /** OAuth scope, the Graph `.default` scope. */
  readonly scope: string;
  /** Origin used in the assertion `aud` claim. Defaults to `authorityBaseUrl`. Differs only in tests with a mock endpoint. */
  readonly assertionAudienceBaseUrl?: string;
  /**
   * Extra accepted values of the access token `aud` claim. The Graph origin (`graphBaseUrl`) and the
   * Graph application id 00000003-0000-0000-c000-000000000000 are always accepted.
   */
  readonly graphAudiences?: readonly string[];
}
/** Builds the only path a grant for `binding` may fetch. Must be pure and derive the path from the binding. */
export interface OperationPathBuilder {
  buildPath(binding: ExpectedBinding): string;
}

export interface GraphClientOptions {
  readonly tenantId: string;
  readonly clientId: string;
  readonly credentials: CredentialProvider;
  /** Operations this registration may serve. Anything else is refused before verification. */
  readonly allowedOperations: readonly OperationId[];
  /**
   * Required. One path builder per allowed operation. A request is refused, with no network call, unless
   * its path equals exactly what the builder returns for the binding.
   */
  readonly operations: Readonly<Record<string, OperationPathBuilder>>;
  readonly signer: Signer;
  readonly usedGrantStore: UsedGrantStore;
  readonly clock: Clock;
  readonly fetch?: FetchLike;
  /** Defaults to global setTimeout. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly random?: (bytes: number) => Uint8Array;
  readonly log?: (event: LogEvent) => void;
  readonly endpoints: GraphEndpoints;
  readonly requestTimeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly maxThrottleRetries?: number;
  /** Retries after a timeout or network error (default 2). Applies only to methods in `retryableMethods`. */
  readonly maxNetworkRetries?: number;
  /** Retries after a 5xx response (default 2). Applies only to methods in `retryableMethods`. */
  readonly maxServerRetries?: number;
  /** Deadline for one call including attempts and sleeps, in ms (default 60000). */
  readonly overallTimeoutMs?: number;
  /** HTTP method of the request (default "GET"). Test seam for future write operations. */
  readonly requestMethod?: string;
  /** Methods that may be retried after a timeout, network error or 5xx (default ["GET"]). */
  readonly retryableMethods?: readonly string[];
  readonly maxRetryAfterSeconds?: number;
  readonly backoffBaseMs?: number;
}

export interface GraphGetRequest {
  readonly grant: unknown;
  readonly binding: ExpectedBinding;
  /** Optional caller cancellation. Aborting ends the call with TIMEOUT_OUTCOME_UNKNOWN / CALLER_ABORTED. */
  readonly signal?: AbortSignal;
}

export interface GraphUpstream {
  readonly service: "graph";
  readonly httpStatus: number;
  readonly requestId?: string;
}

export type GraphResult =
  | { readonly ok: true; readonly status: number; readonly data: unknown; readonly upstream: GraphUpstream }
  | {
      readonly ok: false;
      readonly errorCode: AdapterErrorCode;
      /** Fixed non-secret reason token for audit, for example `RETRIES_EXHAUSTED`. */
      readonly reason: string;
      readonly upstream?: GraphUpstream;
      readonly retryAfterSeconds?: number;
    };

export type { Grant };

