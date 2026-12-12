# ADR-0004: Deterministic policy decides, the LLM never authorizes

Status: Accepted (design baseline)

## Context

Model output is non-deterministic and manipulable by injected content.

## Decision

Decisions come only from a deterministic policy evaluation over the Authority Context. LLM output and SKILL.md are inputs to nothing in the decision path. Decision precedence is BLOCK, then REQUIRE_APPROVAL, then ALLOW. Default is deny.

## Consequences

- Decisions are reproducible and testable.
- Policy evaluation technology (custom evaluator, OPA, Cedar or other) is unresolved and does not affect this decision.
- Fail-closed behavior on errors (INV-03, INV-08, INV-10).

Related: [system architecture](../system-architecture.md), [trust boundaries](../trust-boundaries.md)

