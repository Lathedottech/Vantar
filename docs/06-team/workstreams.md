# Workstreams

Status: draft v0.2. Three independent workstreams. Tasks live only in the team files.

| Workstream | Owner | Tasks | Mission |
|---|---|---|---|
| Team A: Authority Architecture and Security | Team Member A | [team-a-tasks.md](team-a-tasks.md) | Correct, enforceable authority decisions and the Microsoft adapters |
| Team B: Fullstack and AWS | Team Member B | [team-b-tasks.md](team-b-tasks.md) | Public Workspace and AWS application infrastructure on Amplify Gen 2 |
| Team C: Agentic Runtime | Team Member C | [team-c-tasks.md](team-c-tasks.md) | Real OpenClaw agent, isolated, connected only through Vantar, three reproducible scenarios |

How the workstreams meet: [integration-dependencies](integration-dependencies.md). Phases and milestones: [task-board](task-board.md), [integration-plan](integration-plan.md).

## Activity by phase

| Phase | Team A | Team B | Team C |
|---|---|---|---|
| 0 Engineering foundation | Contracts, decision log, requirements, tenant verification | Repository and CI, Amplify check, scaffold and Cognito, evidence capture, rules verification | OpenClaw spike, Bedrock model and KB source |
| 1 Core runtime foundation | Identity and sessions, context and resolution, policy core, grants, decision pipeline | Data models, tables, KMS key, gateway hosting, audit persistence | Tool definitions, MCP server surface |
| 2 Agent runtime integration | Isolation verification | Support hosting | Host and egress, vantar-link, OpenClaw and tool exposure, MCP client, first mediated call |
| 3 Microsoft integrations | Registrations and consent, Graph authentication, wipe handler, live verification | Adapter infrastructure, adapter framework, Entra and Intune read adapters, KB adapter | KB content, instruction file validation |
| 4 Advanced authority enforcement | Evaluator, composition, pinning and canary, VIP and destructive policies | Workspace shell work | Scenario 3 mechanics |
| 5 Human Approval and audit | Approval semantics and revalidation | Approval persistence, approval API, alarms | Status tool and pending handling |
| 6 Workspace and integration | Contract support | Screens and real-agent integration | Provide real runs |
| 7 Testing and submission | Blocked-never-executes proof, final review | Public deployment, AWS documentation | Protocol and attack tests, scenario packages, end-to-end suite, demo, article, runbook |