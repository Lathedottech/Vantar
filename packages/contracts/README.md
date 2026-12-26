# Vantar contracts (v0.1 draft)

Machine-readable contracts for the gateway, adapters, approvals and audit trail. Designs are in `docs/05-engineering/api-contracts.md`, `docs/01-architecture/runtime-authority-model.md`, `docs/04-agent/mcp-integration.md` and `docs/03-microsoft/data-flow.md`. Owner: A.

## Files

| Path | Content |
|---|---|
| `schemas/vantar-contracts.schema.json` | One JSON Schema draft-07 bundle, all types under `definitions` (43) |
| `openapi/gateway.yaml` | OpenAPI 3.0.3 for `/agent/*` and a description-only `/mcp`. Not machine-validated yet |
| `fixtures/valid`, `fixtures/invalid` | `<Definition>.<case>.json`. The definition name is the prefix before the first dot |
| `fixtures/hash-vectors.json` | 3-event audit chain and a params-digest vector |
| `scripts/canonical-json.ps1` | `ConvertTo-CanonicalJson`, `Get-Sha256Hex` |
| `scripts/validate-fixtures.ps1` | Validates fixtures and recomputes hashes |

## Run

```
pwsh packages/contracts/scripts/validate-fixtures.ps1
```

Needs PowerShell 7.5 or later (`Test-Json -SchemaFile`, `ConvertFrom-Json -DateKind`). Exit code 1 on any failure.

## Hashing

`eventHash` is the lowercase hex SHA-256 of the canonical JSON of the event without `eventHash` and with `prevEventHash`. Canonical JSON sorts keys ordinally at every level, has no whitespace, keeps array order and writes integers without decimals (RFC 8785 subset, ASCII strings only).

## Versioning

Draft `contracts-v0.1`, not tagged. It includes the D-071 change, which adds `tenantId` to `Ticket`, `AuthorityContext` (plus `agentTenantId`), `AuditEvent` and, optionally, `TargetResource`; hash vectors are regenerated for it. Not tagged. Consumer sign-off (B, C) is pending. Changes follow section 6 of `api-contracts.md` and use the `contract-change` issue form.

## Not done yet

- TypeScript types are not generated. The planned generator is `json-schema-to-typescript`, which is not installed.
- CI will later use a standard validator (Ajv). The bundle uses only `$ref` inside the same file so it works with both.
