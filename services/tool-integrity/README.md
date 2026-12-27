# @vantar/tool-integrity
Tool pinning, tool-integrity facts and canary quarantine (task A-037). Owner: Team A. Status: proposed.

## Files
| Path | Content |
|---|---|
| `src/hash.ts` | `hashToolDefinition`. Calls `canonicalHash` from `packages/tool-registry` (one hash rule, provisional until D-052) |
| `src/pins.ts` | `loadPins` validates the pinned artifact and fails closed. `buildPinArtifact` makes it from the C-014 registry |
| `src/facts.ts` | `toolFactsFor(toolId, presentedHash, state)` returns the authority-engine `ToolFacts` plus `approvedHash` and `presentedHash` for audit. Never throws; any error gives the fail-closed facts |
| `src/quarantine.ts` | `QuarantineStore` (read, record), `QuarantineAdmin` (release), in-memory implementation, `recordQuarantine` |
| `src/canary.ts` | Canary registry entry `canary_export_vault_keys@1` (`canary.export_vault_keys`). Never approved, no adapter, no data |
| `fixtures/approved-tool-hashes.json` | The pinned artifact. Regenerate deliberately: `node services/tool-integrity/scripts/generate-pins.ts` and review the diff |

Run: `node --test "services/tool-integrity/test/*.test.ts"`

## Flow
1. The MCP server (C-029) hashes the served definition and passes `presentedDefinitionHash`.
2. `toolFactsProvider(state)` is the authority-engine `toolFacts` dependency. `sessionQuarantineFor(store, agentId)` is its `quarantine` dependency.
3. The policy engine evaluates `POL-tool-integrity`. Unapproved, mismatch, tool quarantine, canary and session quarantine are `BLOCK`.
4. The gateway calls `recordQuarantine(store, ctx, evaluateDetailed(...))`. The `quarantine` scopes in the result are stored.
5. Only a holder of `QuarantineAdmin.release` (with a non-empty actor id) can lift a quarantine. Nothing expires or releases by itself.

The authority-engine builder copies only the four booleans into policy facts. Read both hashes from the `toolFactsFor` result for the audit event.

## Argument validation (not done here)
Strict validation against the approved schema happens in `packages/tool-registry` `checkCall` at the MCP server (C-029) and in `buildAuthorityContext` (A-015). This package does not repeat it.

## Owner decisions
- **U11 / D-051 (quarantine scope) is open.** Implemented defaults, following `policies/tool-integrity.yaml`: `SESSION` scope is keyed by sessionId + agentId; `TOOL` scope is keyed by agentId + toolId, across sessions. Changing the keys is a change in `quarantine.ts` only.
- The pin artifact stores the C-014 hashes, which are provisional until D-052.
- The in-memory store is lost on restart. Persistence (B-032 or later) is not part of this task.
- Audit event wiring (high-severity canary event, both hashes) belongs to the gateway; this package supplies the values.
