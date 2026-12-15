# ADR-0008: Policy evaluation technology

Status: Proposed (task A-007). Awaiting acceptance by Team A. Closes decision D-055 once accepted.

## Context

Vantar needs a deterministic Policy Engine ([ADR-0004](0004-deterministic-policy-llm-non-authoritative.md)). It must return three outcomes (`ALLOW`, `REQUIRE_APPROVAL`, `BLOCK`), give reasons for audit, fail closed, run inside a Lambda function, and be testable. The team has about five weeks, three people, and TypeScript as the baseline ([ADR-0007](0007-technology-baseline.md)). The four policy files already exist as `policies/*.yaml`.

## Options

| Criterion | A. Declarative YAML rules and a small TypeScript evaluator | B. Open Policy Agent (Rego) | C. Cedar |
|---|---|---|---|
| Three-way decision | Native (precedence is part of the format) | Possible. The policy returns any structured value. | Not native. Cedar decides allow or deny, so `REQUIRE_APPROVAL` needs a second policy set or annotations. |
| Determinism and fail closed | Controlled by Vantar, a pure function | Deterministic. Evaluation errors need explicit handling. | Default deny, and an explicit forbid wins over permit. |
| Runtime and dependencies | None beyond a schema validator | Adds a runtime (WASM, binary or sidecar) and a new language | Adds a library (WASM bindings) and a new language |
| Reasons for audit (`policyId`, `ruleId`) | Direct | Must be built into the policy output | Policy ids through annotations |
| Learning cost in five weeks | Low | Medium to high | Medium |
| Maturity and ecosystem | None, but the rule model is small | Mature | Newer, AWS-aligned |

The OPA and Cedar properties above come from general knowledge. They were not re-read for this ADR. Check them before reconsidering.

## Decision

Use **declarative YAML rules evaluated by a small TypeScript evaluator** (option A), as already sketched in `policies/`.

- The format is fixed by `policies/schema/policy.schema.json`. Conditions use a closed list of field paths and five operators. There is no expression language and no code in policy files.
- Decision rule: evaluate every rule, take the highest precedence among matches (`BLOCK`, then `REQUIRE_APPROVAL`, then `ALLOW`), and return `BLOCK` when nothing matches.
- Policy input is `context` (the Authority Context) plus `facts` that Vantar derives. The policy never calls a service.

## Determinism guarantee

The engine is a pure function of the policy set and the policy input. It performs no I/O, reads no clock and uses no randomness. Results do not depend on rule order. Reasons are sorted. A missing field, a wrong type or a schema-invalid policy file produces `BLOCK` or a load failure, never an allow. Identical input and policy version give identical output (tested in A-016).

## Consequences

- No new runtime dependency in the decision path, which keeps the Lambda small and the audit simple.
- The evaluator is our code, so it needs thorough tests (table-driven and property tests in A-016) and A's review.
- Expressiveness is limited on purpose. A rule that needs a new fact needs a new field path, a schema change and a contract review.
- Migration to Cedar or OPA stays possible later, because the rules are declarative and the input is a documented contract.

## Rejected options

- **OPA (Rego):** powerful, but a new language and a new runtime for a small rule set, with extra cost in a five-week window.
- **Cedar:** a good fit for permit and forbid, and AWS-aligned, but it does not express `REQUIRE_APPROVAL` natively and adds a library and a language.

## Related

[Policies README](../../../policies/README.md), [runtime authority model](../runtime-authority-model.md), requirements REQ-PO-001 to REQ-PO-005, REQ-TI-001 to REQ-TI-003.
