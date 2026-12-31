# Policies

Status: draft v0.1 (task A-007). The policy format and the rules in these files are design. The Policy Engine (`services/policy-engine`, A-016) loads them with `loadPolicyFiles` (A-039), which rejects malformed YAML, duplicate keys, anchors, aliases and oversized files. Tests in `services/policy-engine/test/real-policies.test.ts` evaluate the scenarios against these real files. Technology decision: [ADR-0008](../docs/01-architecture/architecture-decisions/0008-policy-evaluation-technology.md).

## Files

| File | Policy | Requirement |
|---|---|---|
| `ticket-ownership.yaml` | `POL-ticket-ownership` | REQ-PO-003 |
| `destructive-actions.yaml` | `POL-destructive-actions` | REQ-PO-005 |
| `vip-protection.yaml` | `POL-vip-protection` | REQ-PO-004 |
| `tool-integrity.yaml` | `POL-tool-integrity` | REQ-TI-001, REQ-TI-002, REQ-TI-003 |
| `schema/policy.schema.json` | Format of every policy file | |
| `schema/invalid/` | Samples that the schema must reject | |

The `policyId` must equal `POL-` plus the file name. Rule ids are unique across all files.

## How a decision is made

1. The engine builds the **policy input** for a request: `context` (the Authority Context) and `facts` (values Vantar derives, listed below).
2. Every rule in every file is evaluated. A rule matches when all its conditions hold. Conditions use only the field paths allowed by the schema, and the operators `eq`, `ne`, `in`, `notIn` and `contains`.
3. The decision is the highest precedence among matched rules: `BLOCK`, then `REQUIRE_APPROVAL`, then `ALLOW`. Rule order does not matter.
4. If no rule matches, the decision is `BLOCK` (`defaultDecision` is fixed to `BLOCK`).
5. Any error produces `BLOCK`: a field that is missing from the input, a value of the wrong type, or a file that fails the schema at load time.
6. The result lists the matched rules as reasons (`policyId`, `ruleId`, `message`), sorted by `policyId` then `ruleId`.

## Facts

| Field | Meaning | Computed by |
|---|---|---|
| `facts.operationClass` | `read`, `sensitive-read`, `status`, `destructive` or `canary` | Tool manifest (C-014), integrity module (A-037) |
| `facts.target.isInTicketScope` | The target is the ticket owner, a device owned by the owner, the session's own ticket or approval, or an allowed knowledge base query. Compared by exact match. | Resolver (A-015) |
| `facts.target.isProtectedIdentity` | The target is on the protected identity registry | Resolver (A-015) |
| `facts.target.isEligibleTestDevice` | The device is on the test-device registry | Resolver (A-015) |
| `facts.target.deviceOwnedByTicketOwner` | The device belongs to the ticket owner | Resolver (A-015), re-checked at revalidation (A-042) |
| `facts.tool.isApproved`, `integrityMatch`, `isQuarantined`, `isCanary` | Tool registry and pinned hash state | Integrity module (A-037) |
| `facts.session.isQuarantined` | The session was quarantined | Session service (A-013) |

## Open items

- Approval lifetime is not in the files. It comes from configuration (decision D-069).
- Quarantine scope on an integrity failure is open (D-051). `TOOL` is the documented default proposal.
- The policy version recorded in decisions is the commit id of the policy set (task A-054 freezes it).

## Validate

```powershell
pwsh policies/scripts/validate-policies.ps1
```

Needs PowerShell 7 and Python with PyYAML. It checks each policy file against the schema, the file name against `policyId`, rule id uniqueness, and that every sample in `schema/invalid/` is rejected. This is a developer tool. CI will use a standard validator (task B-001).

## Loading

The gateway loads these files with `loadPolicyFiles` (services/policy-engine, A-039). All four files are required: a missing, duplicated or unexpected file (for example `.yml`) stops loading, and the gateway then blocks everything.
