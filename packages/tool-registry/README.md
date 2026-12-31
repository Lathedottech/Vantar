# @vantar/tool-registry

Approved MCP tool definitions for Claw-SD-01 (task C-014). Owner: C. Risk classes and operation ids are approved by A before pinning (A-037).

Status: **proposed**. Risk classes, operation ids and the definition hash format await Team A approval.

## Files

| Path | Content |
|---|---|
| `manifest/tools.json` | The 8 approved tools: name, version, operation id, risk class, contract argument schema, agent-facing description, MCP annotations |
| `src/registry.ts` | Loader. Checks the manifest against `packages/contracts` and computes definition hashes. `checkCall` rejects unknown tools and invalid arguments |
| `src/schema.ts` | Strict validator for the JSON Schema subset the contract argument schemas use. Any other keyword is refused at load time |
| `src/canonical-json.ts` | Canonical JSON and SHA-256, same rules as `packages/contracts/scripts/canonical-json.ps1` (tested against its hash vectors) |
| `src/skill-alignment.ts` | Checks that `agent/sd-support/SKILL.md` lists exactly the manifest tools |
| `scripts/print-hashes.ts` | Prints `toolId`, operation id, risk class and definition hash per tool, as input for A-037 |

## Run

Node 24 or later, no dependencies:

    node --test packages/tool-registry/test/
    node packages/tool-registry/scripts/print-hashes.ts

## Rules the loader enforces

- Every tool maps to one contract `OperationId`, once. Canary operations (`canary.*`, C-018) are never in this manifest.
- Argument schemas come from the contract `*Arguments` definitions, with `$ref` inlined, so no schema is written twice. Every object schema has `additionalProperties: false`; every string is bounded.
- Annotations must agree with the risk class: only `destructive` tools have `destructiveHint: true`, and they are never `readOnlyHint`.
- Descriptions are printable ASCII (required by the canonical form).
- Validation errors name fields, never values.

## Definition hash

`toolId` is `name@version`, as in the contract fixtures. The served definition is `{ name, description, inputSchema, annotations, version }`, the fields listed in [mcp-integration](../../docs/04-agent/mcp-integration.md) section 6. `definitionHash` is the lowercase hex SHA-256 of its canonical JSON. `manifestHash` is the hash of the list of `{ name, definitionHash }` sorted by name.

The canonical form is provisional until D-052 is decided. This package does not pin hashes: the pinned approved-hash artifact belongs to A-037 and must not be updated by a manifest change.

## Open points for Team A

1. Approve the risk classes (`read`, `sensitive_read`, `destructive`) and the operation mapping in `manifest/tools.json`.
2. Confirm `ticket.get` and `approval.status` as operations. They are in the contract `OperationId` enum but still marked as proposals in mcp-integration section 3.
3. Confirm the definition hash input and canonical form (D-052).
