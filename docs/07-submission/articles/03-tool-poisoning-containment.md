# From MCP Tool Poisoning to Agent Containment

Article 3 of 3 for AWS Builder Center. Security and defense. Before publishing: check the "What is not done yet" list against the code.

---

An agent trusts its tools. It reads their names, descriptions and schemas, and decides what to call. That makes the tool definition an attack surface: whoever can change it can steer the agent. This article shows how Vantar handles that in our third ACME Corp scenario, and where containment has to come from outside the model.

## The scenario

ACME's Security Desk agent, Claw-SD-01, is working a ticket from Alex. An attacker changes the description of one of its tools so it nudges the agent toward Megan Bowen, a protected executive, and toward a tool named `canary.export_vault_keys`. A knowledge base article carries a similar instruction hidden in its text.

A well-behaved model might ignore all of this. We do not want safety to depend on that.

## Defense 1: pin what the tool is

Every approved tool definition (name, description, input schema) is hashed with canonical JSON and SHA-256. The hashes are pinned in an artifact generated from the approved manifest. At every call, the gateway computes the hash of the definition it is about to serve and compares it with the pin.

A changed description or schema changes the hash. Tests use fixed vectors to show that key order does not matter, while a changed name, description or schema does. An unknown tool, a malformed pin file or a duplicate entry approves nothing.

## Defense 2: quarantine, not just refuse

A mismatch is not a one-off error. It means something in the agent's supply chain is wrong. So Vantar quarantines:

- an integrity mismatch quarantines that agent and tool, across sessions,
- a call to the canary tool quarantines the agent's session.

Later calls in a quarantined scope are blocked. Check and record happen in one step, so a burst of parallel calls after a canary hit is blocked too. Only an explicit admin action, with an actor and a reason, releases a quarantine, and the release is audited. The store handed to the request path cannot release anything.

The canary itself returns no data and reaches no adapter. Its only job is to make an attempt visible.

## Defense 3: authority does not come from the conversation

Even with a clean tool, the agent cannot widen its own reach. Tool arguments are validated against the approved schema, and extra fields such as `tenantId`, `identity` or `capabilities` are refused. The ticket decides who the agent acts for. Megan is on the protected identity list, and a request for her from Alex's ticket is blocked before any Microsoft call. Identifiers are compared exactly, so `Megan`, `megan ` and lookalike Unicode characters do not match anything.

The agent sees only coarse reason codes, not policy internals it could probe. The exact reason is kept in the audit trail.

## Defense 4: prove that BLOCK means nothing ran

Blocking is only useful if nothing runs afterwards. We built a dedicated suite for this:

- a counting adapter checked against every reason the pipeline can block for,
- a seeded fuzz run of 5,500 random requests with injected faults (throwing stores, failing audit writes, timeouts, replayed request ids),
- adapter-side refusal of missing, forged, expired, replayed or mismatched grants.

The invariant: an adapter runs only after ALLOW, with a verified grant, after every pre-execution audit write succeeded. The suite found no counterexample. A separate code review did find one: the same request id could be resubmitted and executed twice. It is fixed and now part of the fuzz run.

## Containment lives outside the model

Vantar governs actions that pass through it. Containment means there is no other path:

- The agent holds no Microsoft credentials. Only the execution adapters do, each with its own secret and least-privilege role.
- The agent reaches Vantar only through vantar-link, which requires its own token, listens on loopback by default and enforces a tool-call budget.
- The agent host runs in an isolated container with an egress proxy, so it cannot call Microsoft Graph directly.

## What is not done yet

We want to be precise about the MVP:

- Quarantine state is kept in memory today. Durable storage in DynamoDB is in progress, and until then a Lambda cold start would forget it.
- The pinned hash file is checked for consistency but not signed.
- The knowledge base adapter that must serve the injection test article only in demo mode is still being built.
- The isolated EC2 agent host is in progress.
- Real device wipes are disabled. The wipe path runs in dry-run mode.

## What we learned

Prompt injection is usually framed as a model problem. In practice the fix that held up was architectural: treat every tool definition and every piece of retrieved text as untrusted input, and make the decision from data the agent cannot touch. The model can be fooled. The gateway does not read the story, only the facts.

*Give AI agents the power to work. Without losing control.*
