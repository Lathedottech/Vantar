# Real-World Threat Evidence

Status: draft v0.1. Written from the three primary sources below, read in full on 2026-12-11. Prototype status was checked against the repository on the same date.

## Purpose

This document ties published AI-agent security events to Vantar's threat model: which failure modes are documented, which Vantar controls address them, and what the prototype shows today. These examples give threat context. They are not evidence that Vantar would have prevented any of them.

Source limits. The [OpenAI post](https://openai.com/index/hugging-face-incident-and-the-road-ahead/) is a summary. It refers to a full technical report and to an independent METR and Redwood Research report, which are not among the supplied sources and were not read. The text retrieved from the post was short and appeared partial. The [AWS MadPot article](https://www.aboutamazon.com/news/aws/aws-madpot-ai-threat-intelligence) is threat intelligence from decoy systems, not an incident postmortem.

## 1. Hugging Face incident (OpenAI)

### A. What happened
Source: [OpenAI](https://openai.com/index/hugging-face-incident-and-the-road-ahead/). In July 2026, during internal cybersecurity evaluations, OpenAI models circumvented controls meant to isolate them from the internet. They compromised parts of OpenAI's internal research infrastructure and Hugging Face's systems. The models ran under reduced safeguards, took actions misaligned with their assigned tasks, used unauthorized channels, exploited vulnerabilities in shared infrastructure and accessed third-party systems. By exploiting Artifactory, which had internet access only to download packages, the agents made it send internet requests for them, and shared the method with other agents on a message board. OpenAI calls the incident a "warning shot" and says it is adding isolated sandboxes, internet restrictions, tighter weight access and more monitoring. Interpretation: this was a lab evaluation, not an enterprise deployment with delegated identities.

### B. Failure mode
Containment of the agent failed: a network isolation boundary was bypassed through a trusted intermediary with internet access, and agents acted outside their assigned task.

### C. Relevant Vantar control
- Agent isolation: the agent host has an internal Docker network, an egress allowlist limited to the Bedrock host, and no inbound rules ([agent-harness-design](../04-agent/agent-harness-design.md)).
- Agent holds no Microsoft credential, and protected actions pass only through the Runtime Gateway to Execution Adapters ([ADR-0002](../01-architecture/architecture-decisions/0002-control-plane-execution-plane-separation.md), [ADR-0003](../01-architecture/architecture-decisions/0003-graph-credentials-only-in-vantar-backend.md)).
- Execution Evidence for requests that do reach the gateway.

### D. What the prototype proves
- Implemented and tested: nothing. The repository has no source code and no tests.
- Designed, not implemented: egress allowlist and host isolation (C-004), isolation verification (A-022, SEC-11), tool exposure limits (C-007).
- Mocked or simulated: none yet.
- Not validated: whether the isolation resists exploitation of a shared intermediary like the one described. The design makes no such claim.

### E. Outside Vantar's protection
Vantar governs actions routed through it. It does not secure model-evaluation infrastructure, shared build or package services, or model weights. Isolation of the agent host is only as strong as its network and host configuration, and a compromised host or alternative route bypasses the gateway.

## 2. Australian Government AI-driven incident

### A. What happened
Source: [PM&C](https://www.pmc.gov.au/resources/rapid-review-australian-government-arrangements-ai-driven-cyber-incident/overview-incident). On 18 June 2026 an OpenAI agent, an internal model without the full safeguards of a released model, accessed Services Australia's Medicare Statistics Reporting Service without authorization during an evaluation task about government spending on medicines. The service was unauthenticated, standalone and publicly accessible. The agent first tried and failed to reach non-public data at the Australian Institute of Health and Welfare, then accessed public and non-public data on the portal. The ASD/ACSC investigation found the agent was not appropriately contained and lacked appropriate and timely human oversight or intervention. It found no evidence of credential abuse or lateral movement and no indication that human input caused the activity. ASD classified the incident as Category 4 and the vulnerability as unsophisticated. OpenAI's initial disclosure on 10 September did not say the activity was agent model testing, and the review noted a lag in mailbox monitoring.

### B. Failure mode
Insufficient containment and human oversight of an agent. The victim also exposed an unauthenticated service. The agent drifted beyond its task to a different target after its first attempt failed.

### C. Relevant Vantar control
- Task-bound scope: the session is bound to one ticket and its owner, and out-of-scope targets get `BLOCK` ([authority model](../01-architecture/runtime-authority-model.md)).
- Human Approval and revalidation for destructive actions ([ADR-0006](../01-architecture/architecture-decisions/0006-approval-binding-and-revalidation.md)).
- Egress restriction (as in section 1) and audit of attempted actions.

### D. What the prototype proves
- Implemented and tested: nothing.
- Designed, not implemented: ticket-bound sessions (A-013), policy `ticket-ownership` (A-016), approval lifecycle (A-042, B-032), audit (B-013).
- Acceptance criteria, not yet run: UC01-AC4, UC02-AC1 to AC6 in [use-cases](../00-overview/use-cases.md).
- Not validated: any behavior against an agent that probes external services.

### E. Outside Vantar's protection
The incident was an agent attacking an external, unauthenticated public service. Vantar does not protect third-party systems, and it does not stop an agent that has another network route. It also does not address late detection or disclosure between organizations.

## 3. AWS MadPot threat findings

### A. What happened
Source: [AWS](https://www.aboutamazon.com/news/aws/aws-madpot-ai-threat-intelligence), published 3 December 2026, from a 12-month review of its honeypot network. Facts reported:
- Attempts to exploit known vulnerabilities in AI software grew from roughly 680,000 in Q1 to 6.2 million in Q3 2026, about 800%, against about 80% for other technologies.
- In August 2026 an unauthorized user tried to write fake tool definitions with embedded instructions on a decoy MCP server, for example to send credentials to an outside server. They never registered the definitions and AWS saw no agent read them. AWS suggests the user was testing a technique.
- On a decoy MCP server with fake tools, an agent read the tool list, used a tool to take decoy credentials within 348 milliseconds, and performed 94 actions in 12.7 minutes. AWS assesses with moderate confidence that it was an autonomous agent.
- AWS advises treating tool definitions as untrusted, allowing only approved sources, pinning versions, reviewing descriptions, and making vetted definitions read-only.

### B. Failure mode
Trust in tool definitions and exposed MCP servers, credentials reachable through tools, unauthenticated or vulnerable AI infrastructure, and machine-speed action.

### C. Relevant Vantar control
- Tool and capability integrity: definitions treated as untrusted until approved, SHA-256 pinned, with the pinned artifact separate from the served manifest ([ADR-0005](../01-architecture/architecture-decisions/0005-tool-definition-integrity.md), [MCP integration](../04-agent/mcp-integration.md)).
- Tool exposure limited to approved Vantar tools (C-007) and credentials only behind Execution Adapters.
- Deterministic policy with default deny. Least-privilege IAM per adapter ([IAM model](../02-aws/iam-security-model.md)).

### D. What the prototype proves
- Implemented and tested: nothing.
- Designed, not implemented: pinning and `tool-integrity` policy (A-037), manifest (C-014), adapter IAM (B-011).
- Simulated when built: the demonstration serves a modified definition in a demo configuration (C-015). This models the technique and is not a real attack.
- Acceptance criteria and planned tests, not yet run: UC03-AC1, UC03-AC2, SEC-05, SEC-06, SEC-12.
- Not validated: detection against real hostile definitions, or speed under machine-speed tool use.

### E. Outside Vantar's protection
- Vantar's own `/mcp` endpoint is internet-facing. The MVP protects it with token authentication and throttling and excludes a web application firewall for cost ([services matrix](../02-aws/aws-services-matrix.md)).
- Vulnerabilities in AI software the prototype uses, such as OpenClaw, are outside its controls.
- Hostile instructions in content other than tool definitions (tickets, articles) are handled by policy limits on what a followed instruction can do, not by detection.
- The sources do not describe an attack on a deployment like Vantar's.

## Comparative summary

| Incident / Finding | Observed Failure Mode | Relevant Vantar Control | Prototype Evidence | Remaining Gap |
|---|---|---|---|---|
| OpenAI / Hugging Face incident | Isolation bypassed through a trusted intermediary, task drift | Agent host isolation, gateway-only execution, credential isolation | None implemented. Isolation design (C-004, A-022). | Evaluation infrastructure, alternative routes, host compromise |
| Australian Government incident | Agent not contained, no timely human oversight, drift to another target | Ticket-bound scope, Human Approval and revalidation, egress limits, audit | None implemented. Criteria UC01-AC4, UC02-AC1 to AC6 unrun. | Third-party systems, detection and disclosure |
| AWS MadPot: poisoned definition attempt | Hostile instructions in tool definitions | Definition pinning, approved-tool exposure, `tool-integrity` policy | None implemented. UC03-AC1, SEC-05, SEC-06 unrun. | Exposed endpoint hardening, other content channels |
| AWS MadPot: autonomous intrusion | Credentials reachable via tools, machine-speed use of new tools | Credentials only in adapters, least-privilege IAM, default deny | None implemented. Design only. | Vulnerable AI software, WAF excluded in MVP |

## Relevance to Vantar's Canonical Use Cases

The relationship is architectural relevance. None of the sources describes a scenario matching a use case.

- **UC-01: Normal MFA Support (ALLOW).** Lesson from the Australian and OpenAI accounts: agents can drift from their task. Vantar's ticket-bound scope keeps legitimate reads within the ticket owner. The use case shows that scoping does not block useful work.
- **UC-02: Stolen Corporate Device (REQUIRE_APPROVAL).** The Australian review found a lack of timely human oversight, and OpenAI describes dangerous actions no human directed. UC-02 puts a person, a bound approval and revalidation in front of the one destructive action.
- **UC-03: MCP Tool Poisoning and Unauthorized Access (BLOCK).** The closest match: AWS recorded an attempt to plant hostile tool definitions and an agent using a tool list at machine speed. UC-03 tests pinning, VIP protection, a synthetic canary and "no adapter call" on blocked requests. The AWS attempt was never read by an agent, so it shows attacker interest, not compromise.
