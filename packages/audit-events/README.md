# audit-events (B-013)

Durable audit writer, read-only reader, hash chain verifier and `AUDIT_GAP` metric for the Vantar audit trail. Contract: `AuditEvent` in [`vantar-contracts.schema.json`](../contracts/schemas/vantar-contracts.schema.json), [api-contracts](../../docs/05-engineering/api-contracts.md) section 7. Table: `AuditEvent` from B-007 ([permission matrix](../../docs/02-aws/data-permission-matrix.md)).

Status: part 1 (this package, storage-independent). Part 2 adds the DynamoDB implementation of `AuditTablePort`, the reader Lambda and the AppSync queries `listAuditEvents` and `getDecision`, after B-007 is merged.

## Parts

| File | What it does |
|---|---|
| `src/writer.ts` | `createAuditWriter({ table, ids })` implements the gateway's `AuditSink`. Validates the draft, reads the request's chain, assigns `sequence` and `prevEventHash`, seals `eventHash`, writes with a conditional put. Retries when another writer took the same sequence. Idempotent on `eventId`. Rejects on every error |
| `src/chain.ts` | `computeEventHash` (A-004 rule) and `verifyChain`: sequence, links, hashes, one request and one session per chain, category and event type, and the order rules below. Reports `OPEN` or `CLOSED` |
| `src/reader.ts` | `createAuditReader(table)`: `byRequest` (events plus chain report) and `bySession` (with optional `from`, `to`, `limit` up to 200). No write method |
| `src/alarm.ts` | `createAlarmHook` for the gateway's `onAlarm`: one CloudWatch EMF line, metric `Vantar/AuditGap`. The alarm itself is B-015 |
| `src/memory-table.ts` | In-memory `AuditTablePort` with conditional-put semantics, for tests and local runs |

## Rules the writer enforces

- A rejection before execution means `BLOCK`: the gateway (A-019) already turns a failed write into `BLOCK`. Tested against the real pipeline.
- A chain belongs to one session. A chain with a gap is never extended.
- Payloads must be plain JSON in the canonical subset (ASCII, integers), at most 16 KB.
- SEC-16: payload keys such as `token`, `secret`, `password`, `credential`, `authorization`, `cookie`, `privateKey`, and values that look like a bearer token or a JWT, are refused. Digests and ids are allowed.
- Errors carry a fixed code only (`INVALID_DRAFT`, `FORBIDDEN_CONTENT`, `CHAIN_CONFLICT`, `ABORTED`, `STORAGE`), never draft values.

## Order rules (`verifyChain`)

`tool.request` only first, `authority.evaluation` only right after it, one `policy.decision` before anything else. Nothing after `BLOCK`. Approval events only after `REQUIRE_APPROVAL`, starting with `approval.requested`. A rejected or expired approval ends the request. `execution.started` only after `ALLOW` or `approval.consumed`. `execution.outcome` only right after `execution.started`. Nothing after the outcome.

## Limits

- A removed tail looks like a request that has not finished: the report says `OPEN`. The table policy (B-007) denies deletes to everyone, and point-in-time recovery keeps history.
- Someone able to rewrite every event of a request could re-seal a consistent forged chain. The chain proves what was written is unchanged; the table policy keeps it from being rewritten.
- The writer reads the request's chain before each write, so writer roles need `Query` on `AuditEvent` as well as `PutItem`. They get no update or delete.
- SEC-15 here runs against the in-memory port, not DynamoDB Local. Part 2 adds tests against the DynamoDB implementation.

## Tests

`node --test packages/audit-events/test/*.test.ts` (part of `npm test`): A-004 hash vectors, changed, removed and re-hashed events, impossible orders, concurrent writers, retries, idempotency, session binding, aborts and storage failures, forbidden content, reader queries, the metric line, and the gateway pipeline writing through this writer for `ALLOW`, `BLOCK` and `REQUIRE_APPROVAL`.
