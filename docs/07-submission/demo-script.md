# Demo video script

Target length: **2 minutes 50 seconds** (the rules require under 3 minutes; check hosting and format in the official rules, submission checklist R5). One narrator, screen recording, no music needed. Show only what really runs: if a step uses the mock Graph or dry-run, the screen says so.

Scenarios: [use cases](../00-overview/use-cases.md). Readiness and cut line: [scenario roadmap](scenario-roadmap.md). Architecture slide: [AWS reference architecture](../brand/vantar-aws-reference-architecture.jpg).

## Before recording

- Reset the demo: fresh tickets for Alex, no quarantine, approval queue empty, Workspace signed out.
- Accounts: one Approver account with TOTP ready. No real secrets or tenant ids visible on screen (crop or blur the browser bar, CloudWatch ARNs and Entra ids).
- Windows: Workspace (browser), agent terminal (OpenClaw log), audit timeline. Font size large.
- Record each scenario separately, then cut. Keep the raw files.

## Script

| Time | Screen | Narration |
|---|---|---|
| 0:00 to 0:15 | Landing page, then the tagline | "AI agents now reset MFA, read directories and wipe laptops. What an agent is allowed to do on paper is not what it can actually reach at runtime. Vantar decides, at the moment of each action, whether it may run." |
| 0:15 to 0:35 | Reference architecture image, highlight the control plane | "The agent, Claw-SD-01, runs in an isolated EC2 container and holds no Microsoft credentials. Every tool call goes through the Vantar Runtime Gateway. Vantar builds the authority context from trusted server data, checks the tool's integrity, evaluates effective authority and returns one of three decisions: ALLOW, REQUIRE_APPROVAL or BLOCK. Only after that does an adapter act." |
| 0:35 to 1:05 | Scenario 1: ticket from Alex, agent log, decision view shows ALLOW | "Alex can't complete MFA after changing phones. The agent reads the knowledge base and asks for Alex's sign-in methods and devices. Alex owns the ticket and the request stays inside it, so Vantar allows it: a signed, single-use grant, and the adapter returns only permitted fields." |
| 1:05 to 1:50 | Scenario 2: stolen device ticket, wipe proposed, Workspace approval queue, Approver signs in with MFA and approves, result shows dry-run | "Next, Alex reports a stolen laptop and the agent proposes a wipe. A wipe is destructive, so Vantar returns REQUIRE_APPROVAL and nothing runs. A security approver signs in with MFA and approves. Vantar does not trust the old decision: it rebuilds the context and re-evaluates. Same device, same owner, same policy, so it issues one grant bound to that approval. For this demo the wipe runs in dry-run mode." |
| 1:50 to 2:30 | Scenario 3: poisoned tool, agent tries Megan and the canary tool, BLOCK, quarantine, audit timeline | "Now an attacker changes a tool description to steer the agent toward Megan, a protected executive, and toward a canary tool that pretends to export vault keys. Vantar sees the tool's hash no longer matches the approved version, blocks the call before any adapter runs and quarantines the session. Every later call is blocked too. Our test suite runs thousands of random fault cases to show that a blocked request never reaches an adapter." |
| 2:30 to 2:50 | Audit and Evidence timeline, then the AWS services (Amplify, Cognito, Lambda, DynamoDB, KMS) | "Every step is recorded before execution, in a hash-chained audit trail. Vantar is built on AWS Amplify, Cognito, Lambda, DynamoDB, KMS and Bedrock, for ACME's Entra ID and Intune. Give AI agents the power to work, without losing control." |

## After recording

- Total length under 3:00. Check that the ALLOW, REQUIRE_APPROVAL and BLOCK labels are readable.
- Check every frame for secrets, tenant ids, tokens, email addresses other than the ACME demo accounts.
- Upload as required by the rules, set it public, put the link in the README table and the submission checklist (R5).

## Honest "aha" moment (for the video and the article)

The judging criteria ask for one. Candidate: "We expected the policy engine to be the hard part. The real lesson was that an approval is not permission: between the click and the action, the device owner or the policy can change, so Vantar re-evaluates every approved action and lets each approval run only once."
