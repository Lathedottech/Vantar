# ADR-0005: MCP tool definitions are untrusted until approved and pinned

Status: Accepted (design baseline)

## Context

MCP tool descriptions are text the model reads. A modified or malicious definition can steer the agent (tool poisoning).

## Decision

Tools are registered in the Tool Registry with a reviewed definition and a hash. The Gateway compares the presented definition with the approved hash on each session and call. Unregistered or changed definitions are untrusted and result in BLOCK under the `tool-integrity` policy.

## Consequences

- Defends demo scenario 3.
- Tool changes require a registry update and review.
- Hash scheme and canonicalization to be specified in the design spec (INV-07).

Related: [system architecture](../system-architecture.md), [trust boundaries](../trust-boundaries.md)

