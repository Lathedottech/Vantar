# Evidence: use of the aws-amplify skill in a Kiro session (B-007)

Captured from the Kiro session record, 2026-12-31 (+01:00), from about 14:30. Session ID: `sess_b2067281-c3d9-449a-890f-0aa3109a8744`. Client: Kiro IDE. Workspace: `c:\Users\Bg\Vantar`. Branch: `feat/B-007-data-models`.

## Prompt (from the user)

"let's start b-007"

## Skill loading, in order

| Step | Event | Result |
|---|---|---|
| 1 | Read `references/gen2-data-schema.md` from `C:\Users\Bg\.kiro\skills\aws-amplify` (sections on authorization rules, modes, `.identifier()`, field types) | Succeeded |
| 2 | Read `references/gen2-data-relationships.md` (secondary indexes, enums, custom types) | Succeeded |
| 3 | Searched the Gen 2 references for table settings and grants (`gen2-cdk-geo-pubsub.md`, `gen2-functions.md`) | Succeeded |

## What the skill changed in the work

- Group rules use `allow.groups([...]).to(["read"])` with a `userPool` default mode, as the skill says. No `publicApiKey`, `guest` or `owner` rule, since the skill warns that rules combine and the most permissive wins.
- `.identifier(["agentId"])`, `["ticketId"]`, `["approvalId"]` replace the generated `id`, so the models keep the contract keys.
- Enums are top-level `a.enum` referenced with `a.ref(...).required()`, because the skill notes that `a.enum([...]).required()` does not exist.
- The approval queue index uses `.secondaryIndexes()` with a named `queryField`, the skill's preferred way to add a GSI.
- `AuditEvent` and `Session` are plain CDK tables in their own stack (`backend.createStack`), not Data models, so AppSync cannot reach them.

## What this shows and what it does not

- Shows: the session read the installed skill's Gen 2 data references before writing the data schema, and the schema follows them.
- Does not show: the table policy, the KMS HMAC key and the grant functions came from the skill. Those come from the AWS CDK documentation in `node_modules/aws-cdk-lib` and the project's IAM security model.

## Result of the session

B-007 on branch `feat/B-007-data-models`: `amplify/data/resource.ts`, `amplify/storage/vantar-storage.ts`, tests for both, `docs/02-aws/data-permission-matrix.md`. Commit hash is added to the index when committed.
