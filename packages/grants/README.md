# @vantar/grants

Signs and verifies grants (task A-018). A grant is the signed, single-use authorization the control plane gives an execution adapter. It is never given to the agent.

Run the tests (Node 24, no dependencies):

    node --test "packages/grants/test/*.test.ts"

## API

- `canonicalJson(value)` and `paramsDigest(params)`: canonical JSON (keys sorted ordinally, no whitespace, integers only, ASCII only) and its lowercase hex SHA-256.
- `issueGrant(claimsInput, signer, clock, ttlSeconds)`: returns `{ claims, signature }`. `signature` is base64url of the MAC over the canonical JSON of the claims. `ttlSeconds` is 1 to 300 and comes from configuration (D-069).
- `verifyGrant(grant, expected, signer, clock, usedStore)`: resolves `{ ok: true, claims }` or `{ ok: false, reason }`. It never throws. Order: shape, key id, signature, validity window, binding (request, operation, target, paramsDigest), then the single-use mark. A rejected grant is not marked used.
- `Signer`: `sign`, `verify`, `keyId`. `hmacTestSigner(key)` is the local test double (HMAC-SHA256, `node:crypto`).
- `UsedGrantStore`: `markUsed(grantId, expiresAtMs)` must be atomic. `InMemoryUsedGrantStore` is the local implementation.

Reason codes are internal. Adapters return a generic refusal to callers and put the code in the audit event.

## Production

Production uses AWS KMS `GenerateMac` and `VerifyMac` (HMAC_SHA_256) with the key in `VANTAR_GRANT_KEY_ARN` (B-007) behind the same `Signer` interface. That adapter is not implemented here. A DynamoDB conditional put will back `UsedGrantStore`. The `Signer` interface is synchronous, so a KMS-backed signer needs it to become async first (open decision).

Never log grants, signatures or keys.
