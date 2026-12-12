# ADR-0006: Bind approvals to the request and revalidate before execution

Status: Accepted (design baseline)

## Context

A generic approval can be replayed or applied to a different target, and policy or resource state can change while approval is pending.

## Decision

An approval binds requestId, operation, target resource and an argument digest. It is single-use and expires. After approval the Gateway re-resolves context and re-evaluates policy. A BLOCK result discards the approval. The requester cannot approve their own request.

## Consequences

- Defends demo scenario 2 (Intune Wipe).
- Approval storage needs atomic consume semantics.
- Adds latency after approval, accepted for safety (INV-04, INV-05).

Related: [system architecture](../system-architecture.md), [trust boundaries](../trust-boundaries.md)

