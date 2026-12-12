# ADR-0003: Microsoft credentials live only in Vantar execution adapters

Status: Accepted (design baseline)

## Context

OpenClaw is an independently deployed runtime and sits in an untrusted zone. A credential in the agent can be exfiltrated or misused through prompt injection.

## Decision

Entra/Graph and Intune credentials are held only by execution adapters in the Vantar backend. OpenClaw never receives them and has no route to those APIs.

## Consequences

- Compromise of the agent does not yield Microsoft access.
- Every Microsoft call is attributable to a Vantar decision.
- Secret store product and rotation are unresolved decisions.

Related: [system architecture](../system-architecture.md), [trust boundaries](../trust-boundaries.md)

