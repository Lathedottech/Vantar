# @vantar/grants

Signs and verifies grants (task A-018). A grant is the signed, single-use authorization the control plane gives an execution adapter. It is never given to the agent.

Run the tests (Node 24, no dependencies):

    node --test "packages/grants/test/*.test.ts"

## API

- `canonicalJson(value)` and `paramsDigest(params)`: canonical JSON (keys sorted ordinally, no whitespace, integers only, ASCII only) and its lowercase hex SHA-256.
- `issueGrant(claimsInput, signer, clock, ttlSeconds)`: async, resolves `{ claims, signature }`. `signature` is base64url of the MAC over `"vantar-grant-v1\0"` followed by the UTF-8 canonical JSON of the claims (domain separation, `GRANT_MAC_DOMAIN`). Issue and verify use the same prefix. `ttlSeconds` is 1 to 300 and comes from configuration (D-069).
- `verifyGrant(grant, expected, signer, clock, usedStore)`: resolves `{ ok: true, claims }` or `{ ok: false, reason }`. It never throws. Order: expectation (exactly one of `expected.params` and `expected.paramsDigest`, else `INVALID_EXPECTATION`), shape, signature (a non-canonical base64url signature is `BAD_SIGNATURE`), lifetime (`expiresAt - issuedAt` at most 300 s, else `TTL_TOO_LONG`), validity window, binding (`requestId`, `operation`, `target`, params digest, `policyVersion` when given), approval (`requireApproval` gives `APPROVAL_REQUIRED` when the grant has no `approvalId`; `expectedApprovalId` must match exactly, else `APPROVAL_MISMATCH`), then the single-use mark. A rejected grant is not marked used. When `expected.params` is given, the digest is computed here from the params the adapter will execute.
- Clock skew: a fixed leeway of 2 seconds (`CLOCK_LEEWAY_SECONDS`) applies to the not-yet-valid and expired checks.
- `Signer`: async `sign(bytes): Promise<Uint8Array>`, `verify(bytes, mac): Promise<boolean>`, and `keyId`. `hmacTestSigner(key)` is the local test double (HMAC-SHA256, `node:crypto`).
- `UsedGrantStore`: `markUsed(grantId, expiresAtMs)` must be atomic. `InMemoryUsedGrantStore` is a test double without eviction (records are never removed). Production uses a DynamoDB conditional put with a TTL attribute (B-007).

Reason codes are internal. Adapters return a generic refusal to callers and put the code in the audit event.

## Production

Production uses AWS KMS `GenerateMac` and `VerifyMac` (HMAC_SHA_256) with the key in `VANTAR_GRANT_KEY_ARN` (B-007) behind the same `Signer` interface. That adapter is not implemented here. A DynamoDB conditional put will back `UsedGrantStore`. The `Signer` interface is async so a KMS-backed signer fits.

## Key rotation (D-073)
`GrantClaims.keyId` is required. `issueGrant` copies `signer.keyId` into the claims, so the key id is inside the MAC input and cannot be changed without breaking the signature. `verifyGrant` rejects a grant whose `claims.keyId` differs from the given signer's `keyId` with `KEY_ID_MISMATCH` (checked after the signature, so the claim is trusted). `expected.keyId` is an optional extra pin with the same reason code.

Superseded by the key ring below; the map description still applies to custom lookups. The verifier holds a map `keyId -> Signer` and picks the signer by `claims.keyId` before calling `verifyGrant`. Read `claims.keyId` only to choose the signer. Treat a key id missing from the map as a rejection. A forged key id cannot pass, because the chosen key must also verify the MAC. KMS key management is not implemented here.
Never log grants, signatures or keys.

### Key ring
`KeyRing` is `get(keyId): Signer | undefined`. `createKeyRing(signers)` builds an in-memory one (duplicate key ids throw). `verifyGrant(grant, expected, signerOrRing, clock, usedStore)` accepts either one `Signer` (unchanged) or a `KeyRing`. With a key ring:
1. After the expectation check, it reads `claims.keyId` from the unverified grant only to choose the key. A missing or malformed id is `MALFORMED_GRANT`; an id the ring does not know is `UNKNOWN_KEY_ID`. This happens before any other processing of the grant.
2. The MAC is verified with the chosen key (`BAD_SIGNATURE` otherwise).
3. `claims.keyId` must still equal the chosen signer's `keyId` (`KEY_ID_MISMATCH`), and `expected.keyId` still pins when given.
A forged `keyId` cannot downgrade to another key, because that key must verify the MAC. Passing an object that has both `verify` and `get`, or neither, is `INTERNAL_ERROR`. During rotation, keep the old key in the ring until its last grant has expired (300 s at most).