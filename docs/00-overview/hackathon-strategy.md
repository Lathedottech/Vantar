# Hackathon Strategy: AWS Amplify Your Ideas

Status: draft v0.1. This plan does not guarantee any result. The task and milestone plan is in [task-board](../06-team/task-board.md) and [integration-plan](../06-team/integration-plan.md). Scenarios are defined once in [overview](overview.md) section 5.

## 1. Official requirements and their sources

The only source for the requirements below is the brief supplied by the project owner (Prompt 01, product foundation). They have not been checked against the official hackathon pages from this repository. B-029 must verify each row against the official rules and record the URL and date.

| # | Requirement | Source | Verification |
|---|---|---|---|
| R1 | Proof that the Amplify Skill was installed and used through AWS Agent Toolkit | Project owner brief | **To verify:** what counts as proof, and the accepted format |
| R2 | Deployment on AWS Amplify using the required Free Tier | Project owner brief | **To verify:** what "Free Tier" covers for a Gen 2 backend (see [cost-estimates](../02-aws/cost-estimates.md) section 2) |
| R3 | Publicly accessible working application | Project owner brief | **To verify:** whether sign-in is allowed and how judges receive demo accounts |
| R4 | GitHub repository and README | Project owner brief | **To verify:** public visibility, license requirement |
| R5 | Demo video under three minutes | Project owner brief | **To verify:** hosting and format |
| R6 | Article of at least 500 words | Project owner brief | **To verify:** where it must be published |
| R7 | One category tag | Project owner brief | **To verify:** tag list and exact format |
| R8 | Original unpublished work | Project owner brief | **To verify:** treatment of open-source components (OpenClaw) and AI-assisted development |

Judging weights (project owner brief). To verify against the official page.

| Criterion | Weight |
|---|---|
| Technical Innovation and Originality | 25% |
| Craft and Execution | 25% |
| Usefulness and Impact | 25% |
| Creativity and Storytelling | 25% |

Dates supplied by the project owner (opening December 7, 2026, 5:00 PM PST; submission deadline January 15, 2027, 11:59 PM PST) are in [hackathon-timeline](../07-submission/hackathon-timeline.md) and also need verification. Details not stated and not assumed: team-size rules, disclosure rules for AI tools, prizes, and whether AWS costs outside Amplify are acceptable.

## 2. Strategy by criterion

For each criterion: what judges can see, the evidence Vantar will provide, and what is not claimed. Claims depend on implementation. As of today nothing is implemented (see [overview](overview.md) section 8).

### 2.1 Technical Innovation and Originality (25%)

| Emphasis | Evidence to show | Source of truth |
|---|---|---|
| Effective Authority | Authority Context and decision reasons visible for each request in the workspace | [authority model](../01-architecture/runtime-authority-model.md) |
| Capability Composition | At least one rule where two calls that pass alone produce a higher decision together (A-036, P1) | same |
| Runtime Enforcement | A blocked request leaves no execution call. The proof method is test SEC-12. | [testing strategy](../05-engineering/testing-strategy.md) section 6 |
| Contextual authorization | Same tool, different decision depending on target and ticket owner (scenario 1 against scenario 3) | policies |
| Human-in-the-loop control | Approval bound to request and target, revalidated before execution (scenario 2) | [ADR-0006](../01-architecture/architecture-decisions/0006-approval-binding-and-revalidation.md) |
| MCP tool integrity | A changed tool definition is detected and quarantined per policy (scenario 3) | [ADR-0005](../01-architecture/architecture-decisions/0005-tool-definition-integrity.md) |

Risk: Capability Composition is the most original element and a P1 task. If it is cut, do not claim it. Keep one visible rule if at all possible.

### 2.2 Craft and Execution (25%)

| Emphasis | Evidence | Gate |
|---|---|---|
| Real OpenClaw integration | `Claw-SD-01` runs on OpenClaw and calls Vantar tools. Recording shows the real agent, not a script. | M3 |
| Working Runtime Gateway | Public or demonstrable `/mcp` rejects unauthenticated calls and returns the three decisions | M2 |
| Actual policy enforcement | Four policies evaluated deterministically, decisions with reasons | M2 |
| Microsoft integration | Live reads for Alex in the ACME demo tenant. Wipe against a dedicated test device only, or a clearly labeled dry run if the tenant lacks Intune capability | M4 |
| Reliable public Amplify Workspace | Stable URL, approval queue, decision view, audit timeline | M6 |
| Security and regression testing | Mandatory cases SEC-01 to SEC-16 passing in CI | M5 |

Risks: Intune license or enrolled test device may be missing (R2 in the [integration plan](../06-team/integration-plan.md)). Say plainly in the demo if wipe is a dry run. The Amplify allowance could pause the app (R4). OpenClaw MCP compatibility is unconfirmed (R3).

### 2.3 Usefulness and Impact (25%)

Concrete problem: IT support teams want agents to resolve routine tickets (for example MFA problems after a phone change) while destructive actions on identities and devices stay under control.

What Vantar shows:
- Legitimate work is allowed and finishes with evidence (scenario 1).
- A destructive action waits for a person and executes once, on the intended device only (scenario 2).
- An out-of-scope request returns no data and triggers no execution (scenario 3).

What is not claimed: market size, adoption, or measured reduction in incidents. The article may state the hypotheses in [problem-statement](problem-statement.md) section 8 as hypotheses. If a time or effort figure is quoted, it must come from a measurement taken in the demo.

### 2.4 Creativity and Storytelling (25%)

Central question: **"An AI agent can be useful and autonomous, but who controls what it can actually do?"**

Narrative arc, using the three scenarios:
1. The agent helps Alex with MFA. It is useful, and Vantar allows it (scenario 1).
2. The agent proposes something irreversible. Autonomy meets a person's decision (scenario 2).
3. The agent is steered toward Megan. Its declared permissions would have allowed the read. Its Effective Authority did not (scenario 3).

Ending: the thesis, Declared Permissions ≠ Effective Authority, and the tagline. Keep it concrete. One call-out per scenario on screen showing the decision and its reason.

## 3. Category recommendation

The official page (checked 2026-12-16, see [judging-criteria](../07-submission/judging-criteria.md) section 4) lists five tags: `#workplace-efficiency`, `#daily-life-enhancement`, `#commercial-potential`, `#social-good` and `#personal-expression`.

| Factor | #workplace-efficiency | #commercial-potential |
|---|---|---|
| Fit with the demonstrated MVP | Strong. The MVP is an IT support workflow where an agent handles tickets under control. | Moderate. The MVP shows the control, not a business. |
| Evidence available in the MVP | Working scenarios, approval flow, task completion | None yet: no pricing, customer research or market data |
| Risk of overclaiming | Low | High unless the team adds evidence |
| Story match | "Agents can do support work safely" | "A product category for agent authority" |

**Recommendation: `#workplace-efficiency`.** Revisit only if the team produces concrete commercial evidence before submission and if the official tag definitions favor it. Select exactly one tag.

## 4. Submission execution plan

Owners follow [responsibilities](../06-team/responsibilities.md). Task ids refer to the team files listed in the [task board index](../06-team/task-board.md).

### 4.1 Amplify Skill evidence (R1)

- Verify the exact definition of acceptable proof (B-029).
- Capture evidence at the time it happens, not afterward: the installation step and output, the session in which the skill is used, dates and times, and the repository change it produced. Store screenshots or logs under `docs/07-submission/evidence/` with a short index.
- Do not fabricate or reconstruct evidence after the fact. If a step was not performed, do it, then record it.
- Owner: B. Status: not started.

### 4.2 Public application readiness (R2, R3)

- Amplify deploy from `main`, stable URL, sign-in for judges with short-lived demo accounts, no secrets in the bundle (B-004, B-004, B-028).
- Resolve the Free Tier question first (B-003). Monitor allowance notifications. Check the site on each judging day.
- Agent host (EC2) running and verified before judging, and stopped afterward (C-028).
- Placeholder for the URL in the README until it exists.

### 4.3 GitHub repository readiness (R4)

- Public repository with README (placeholders replaced), license decided, no secrets (secret scan), clear docs, and CI passing (B-001/B-001, B-036).
- Tag a submission commit. Do not change the repository after the deadline unless the rules allow it.

### 4.4 Demo video (R5)

Under three minutes, with a margin. Proposed timing, to confirm against the final script (C-026, [demo-script](../07-submission/demo-script.md)):

| Time | Content |
|---|---|
| 0:00 to 0:20 | The question and the thesis |
| 0:20 to 0:55 | Scenario 1: `ALLOW`, evidence |
| 0:55 to 1:50 | Scenario 2: `REQUIRE_APPROVAL`, Human Approval in the workspace, execution on the test device or labeled dry run |
| 1:50 to 2:40 | Scenario 3: poisoned tool definition, unauthorized request, `BLOCK`, no adapter call, quarantine |
| 2:40 to 2:55 | Close: architecture in one frame, tagline, URL |

Record real runs. Rehearse three times. Keep a recorded fallback in case the live agent misbehaves.

### 4.5 Article (R6)

At least 500 words, verified by count. Structure: the question, the gap between declared permissions and Effective Authority, how Vantar works, the three scenarios, what was built on AWS, what is not done, what was learned. Outline in [article-outline](../07-submission/article-outline.md). Owner: C, reviewed by A for technical accuracy and by B (C-031).

### 4.6 Cost disclosure (required)

The official page requires the article to say what the app costs to run (see [submission-checklist](../07-submission/submission-checklist.md) R6). List the AWS services used, which are covered by the Amplify plan and which are not (EC2, Bedrock, API Gateway, Secrets Manager, KMS and CloudWatch bill separately), what credits were applied, and the measured cost of the demo period. Estimates are not shown as measurements. See [cost-estimates](../02-aws/cost-estimates.md).

### 4.7 Final validation checklist

- [ ] R1 to R8 each verified against the official rules, with URL and date recorded.
- [ ] Public URL works in a clean browser session. Judges can sign in.
- [ ] Amplify allowance and AWS Budgets checked on the submission day.
- [ ] Agent host is running and `Claw-SD-01` completes scenarios 1 to 3 from a clean state, three times in a row.
- [ ] Security suite and end-to-end suite pass on the submission commit.
- [ ] README has no placeholders left, links work, status table is accurate.
- [ ] No secrets in the repository or the recording. Tokens and tenant details are not visible.
- [ ] Demo video is under three minutes and public.
- [ ] Article is at least 500 words and published where required.
- [ ] One category tag selected.
- [ ] Amplify Skill evidence is complete.
- [ ] Anything not implemented is described as not implemented.
- [ ] Original work statement and third-party components (OpenClaw, libraries) disclosed as required.

## 5. Open questions

| # | Question | Owner |
|---|---|---|
| Q1 | Official rules text for R1 to R8, and confirmation of the dates in the timeline | B (B-029) |
| Q2 | What the required Free Tier covers for the Amplify Gen 2 backend | B (B-003) |
| Q3 | Whether AI-assisted development and OpenClaw usage need disclosure | B |
| Q4 | Category tag definitions | B |
| Q5 | Scenario 3 quarantine scope: tool or session (U11) | A |
| Q6 | Whether wipe will run live or as a labeled dry run (depends on the Intune license and test device) | A |
