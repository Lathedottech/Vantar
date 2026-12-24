# Architecture

Vantar has a control plane and an execution plane. The control plane decides; the execution plane holds the only credentials for protected systems. The agent reaches Vantar only through the Runtime Gateway.

| Component | Where | Status |
|---|---|---|
| Runtime Gateway (HTTP API and stub Lambda) | `amplify/functions/gateway/`, `amplify/backend.ts` | Stub. Returns 401 without a bearer token, 501 otherwise (B-010, PR open). |
| Agent identity and sessions | `packages/agent-identity/` | Built and tested (A-013). |
| Authority Context builder | `services/authority-engine/` | Built and tested (A-015). |
| Policy files | `policies/` | Format defined; rule content in progress (A-007). |
| Policy Engine, approval, grants, adapters | `services/` | Not built. |
| Workspace (front end) | `apps/workspace/` | Minimal static page on Amplify Hosting (B-004). |
| Backend auth | `amplify/auth/` | Cognito user pool with groups Admin, Approver, Viewer (B-004). |

Deployment: Amplify Gen 2 hosts the Workspace and the backend, in `eu-central-1`. The agent runs separately on EC2 with Docker, not in this repository's deployment.

Trust boundaries and invariants: [trust boundaries](../../docs/01-architecture/trust-boundaries.md). Full design: [system architecture](../../docs/01-architecture/system-architecture.md), [authority model](../../docs/01-architecture/runtime-authority-model.md), [execution lifecycle](../../docs/01-architecture/execution-lifecycle.md). Decisions: [ADRs](../../docs/01-architecture/architecture-decisions/).
