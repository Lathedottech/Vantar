# ADR-0007: Technology baseline

Status: Accepted (design baseline)

## Context

The team needs a common direction for the hackathon.

## Decision

TypeScript for backend, contracts and workspace. AWS Amplify Gen 2 is the application platform for the workspace (React, Cognito, AppSync, DynamoDB). OpenClaw runs as an independent agent runtime (Docker on EC2, Bedrock as model). Other AWS services are chosen by responsibility, cost and security.

## Consequences

- Contracts in `packages/contracts` are shared TypeScript types plus schemas.
- Backend compute, policy technology and OpenClaw integration mechanism and version remain open in the decision log.

Related: [system architecture](../system-architecture.md), [trust boundaries](../trust-boundaries.md)

