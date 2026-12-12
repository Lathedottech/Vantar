# ADR-0002: Separate control plane from execution plane, with mandatory mediation

Status: Accepted (design baseline)

## Context

Agents can call tools directly. If any path to a protected system bypasses Vantar, a declared policy has no effect on effective authority.

## Decision

Split Vantar into a control plane (decides, holds no protected-system credentials) and an execution plane (adapters that act). The agent reaches Vantar only through the MCP Gateway. Adapters accept only signed, single-use grants issued by the control plane.

## Consequences

- Enforcement is structural, not behavioral (INV-01, INV-02, INV-06).
- Requires network isolation of the agent from adapters and Microsoft APIs.
- Adds a grant-signing and verification mechanism to design.

Related: [system architecture](../system-architecture.md), [trust boundaries](../trust-boundaries.md)

