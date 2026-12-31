# graph-auth (A-025)

Certificate-based app-only Graph access plus the grant hook every Graph adapter call goes through. Used by B-034 and A-030. Dependencies: `node:crypto`, global `fetch`, and `packages/grants` (relative import).

## Use

```ts
const client = createGraphClient({
  tenantId, clientId,                       // VANTAR_TENANT_ID, VANTAR_*_CLIENT_ID (see graphAuthConfigFromEnv)
  credentials,                              // CredentialProvider
  allowedOperations: ["entra.user.get"],    // default deny: anything else is refused
  signer, usedGrantStore, clock,            // passed to verifyGrant
  endpoints: { graphBaseUrl, authorityBaseUrl, scope },
});
const result = await client.get("/v1.0/users/{id}?$select=id", { grant, binding });
```

`get` never throws. It returns `{ ok: true, status, data, upstream }` or `{ ok: false, errorCode, reason, upstream?, retryAfterSeconds? }`. `errorCode` is an `AdapterErrorCode` from the contract schema. `reason` is a fixed non-secret token for the audit event.

## Endpoints

Rule FP-01 keeps Microsoft host names out of everything except `services/execution-adapters/`, so this package has no host defaults. The adapter passes:

- `graphBaseUrl`: the Graph origin (`https://` plus the Graph host).
- `authorityBaseUrl`: the Entra login origin.
- `scope`: the Graph `.default` scope.
- `assertionAudienceBaseUrl` (tests only): the assertion `aud` origin when the token endpoint is a mock. Defaults to `authorityBaseUrl`.

`http` is accepted only for loopback hosts.

## Credential secret

`CredentialProvider.getCertificate()` returns `{ privateKeyPem, certificatePem?, thumbprintSha256? }`. Production stores one JSON secret per registration in Secrets Manager, for example `vantar/dev/entra-reader/certificate`:

```json
{ "privateKeyPem": "-----BEGIN PRIVATE KEY-----...", "certificatePem": "-----BEGIN CERTIFICATE-----...", "thumbprintSha256": "<hex or base64url SHA-256 of the cert DER>" }
```

Configuration holds only the ARN (`VANTAR_ENTRA_SECRET_ARN` and the Intune variants). The Secrets Manager call is not implemented here. If `certificatePem` is present, `x5t` (SHA-1) and, when `thumbprintSha256` is absent, `x5t#S256` are computed from its DER bytes. No X.509 parsing is done.

## Behavior

- Assertion: RS256, `exp` 9 minutes after `iat`, random `jti`, `iss` = `sub` = client id, header `x5t#S256` (and `x5t`).
- Access token: only the `tid` claim is read. A token whose `tid` differs from the configured tenant is rejected before it is cached or used (D-071). Cached in memory until expiry minus 60 s. One in-flight acquisition is shared.
- Order per call: path check, allow-list check, `verifyGrant` with the exact binding, then network. A refused grant makes no network call. A grant is single use, so retries of one call reuse the one verification.
- 401: refresh once and retry once. 403: not retried, `PERMISSION_MISSING`. 404: `TARGET_NOT_FOUND`. 429: waits `Retry-After` (seconds or date) up to `maxThrottleRetries`; if the value is above `maxRetryAfterSeconds` it does not wait and returns `THROTTLED` with `retryAfterSeconds`. 5xx and network errors: `maxServerRetries` with exponential backoff, then `UPSTREAM_UNAVAILABLE`. Timeout: `TIMEOUT_OUTCOME_UNKNOWN`. Oversized or non-JSON body: `INVALID_RESPONSE`. Redirects are not followed.
- Paths must start with `/v1.0/`. Absolute URLs, `..`, `//`, backslashes, control characters, `#`, `@`, and encoded variants (decoded up to three times) are refused.
- Logs carry fixed codes only. Tokens, assertions, keys and Authorization headers never reach logs, results or error messages.

## Not done

GET only. No POST for wipe (A-030 needs it, with the same hook). No Secrets Manager provider. Certificate expiry and rotation are not checked.
