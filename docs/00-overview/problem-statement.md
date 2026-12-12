# Problem Statement

Status: draft v0.1. Facts carry a source and the date read. Hypotheses are labeled and are not claimed as proven. Terminology is defined in [product-vision](product-vision.md) section 1.

## 1. Current problem

AI agents are starting to work inside enterprise systems. They read tickets, query directories, change device state and call APIs. To do this they use tools, MCP servers, APIs and delegated identities. The organization decides what the agent is allowed to do by declaring permissions: a role, an API scope, a tool list, a set of instructions.

The problem is the gap between that declaration and what the agent can actually cause. That gap is the difference between declared permissions and Effective Authority. Controls that rely on the declaration can pass a request that the organization never meant to allow.

## 2. Root causes

| # | Cause | Evidence |
|---|---|---|
| RC1 | Tool and API permissions are granted per tool or per API surface, while the risk depends on the target, the identity and the task | F3, H1 |
| RC2 | Instruction files and tool descriptions are text for the model, not controls | F1, F2 |
| RC3 | Combining tools can create access paths that no single tool grant described | H2 |
| RC4 | An agent acts for a delegated identity, so its reach follows that identity's reach | H3 |
| RC5 | Content the agent reads (tickets, articles, tool results, tool descriptions) can contain instructions the model may follow | H4 |
| RC6 | Evidence is usually produced after the action | H5 |

## 3. Security and operational consequences

Consequences that follow if RC1 to RC6 are not addressed (hypotheses H1 to H5 until demonstrated):

- An agent working one person's ticket reads or changes another person's account or device.
- A destructive action, such as a remote device wipe, runs without a person ever deciding on it.
- A changed or malicious tool definition steers an agent toward resources outside its task.
- Reviewers find out afterward, from logs, that an unauthorized action already ran.
- Organizations respond by withholding agent access, which removes the efficiency benefit, or by granting it broadly, which increases risk.

## 4. Why existing controls may leave gaps

This section describes categories of control in general terms. It makes no claim about any specific product.

| Control category | What it does well | Where a gap may remain (hypothesis) |
|---|---|---|
| Role or scope based permissions on APIs | Limits which API operations an app may call | May not express "only the ticket owner's records" or "only this test device" for a given request |
| Instructions and prompt-level guardrails | Shape behavior in the usual case | Not enforcement. They depend on the model following them (F1). |
| Network and credential isolation | Removes routes and secrets | Does not decide whether an allowed route should be used for this request |
| Logging and SIEM style monitoring | Gives review and detection after the fact | Does not stop the action that already ran |
| Static review of tool lists | Catches obvious tool risks | May miss combinations and later changes to definitions |

These controls remain necessary. The hypothesis is that a decision point at execution time, using the full request context, closes a gap they leave.

## 5. The problem Vantar addresses

Vantar addresses one problem: deciding, at the moment an agent requests a protected action, whether that action is within the authority the organization intends, and enforcing the decision before the action runs.

Concretely, for each request Vantar builds an Authority Context, evaluates Effective Authority, applies deterministic policy and returns `ALLOW`, `REQUIRE_APPROVAL` or `BLOCK`. Protected-system credentials are held only by Execution Adapters, so a blocked request is never executed. Human Approval and Execution Evidence complete the control. Boundaries and limits are in [product-vision](product-vision.md) section 8.

## 6. ACME Corp examples

ACME Corp is the demonstration enterprise. The agent is `Claw-SD-01` (OpenClaw). Protected systems: Microsoft Entra ID, Microsoft Graph, Microsoft Intune and the ACME Support Knowledge Base. Alex Wilber is the ticket owner. Megan Bowen is a protected VIP identity. The three scenarios are defined once in [overview](overview.md) section 5.

| Scenario | Gap it illustrates |
|---|---|
| 1 Normal MFA Support | Legitimate work must keep flowing. Declared read permissions exist, and the request is within the ticket owner's scope. |
| 2 Stolen Device | The wipe permission exists and is valid. Whether it should run now, on this device, for this ticket, is a decision for a person. |
| 3 MCP Tool Poisoning and Unauthorized Access | Declarations (a tool description, a read permission) are exactly what the attack uses. The agent has the permission to read directory data. The ticket gives it no authority over Megan. |

Capability Composition example (design illustration, not part of the three scenarios): reading a user's profile is acceptable, and so is a later credential-affecting action on a different tool. Together they could give the agent a path to change a user it was never assigned. Vantar's design tracks capabilities used in a session so that combination can be evaluated.

## 7. Desired outcomes

| Outcome | How the demonstration shows it |
|---|---|
| Legitimate support work proceeds | Scenario 1 returns `ALLOW` with Execution Evidence and no change to any system |
| Destructive actions need a person | Scenario 2 produces no wipe until a Human Approval bound to the request and the dedicated test device exists |
| Out-of-scope access fails | Scenario 3 returns `BLOCK`. No Execution Adapter is called and no information about Megan is returned. |
| A changed tool definition is detected | Scenario 3 shows the integrity check, and the policy-defined quarantine |
| The record is complete | Each scenario has separate request, evaluation, decision, approval (where relevant), execution and outcome events |

## 8. Facts and hypotheses

### Verified facts

Read on 2026-12-11. These support RC1 to RC2. They do not prove the product hypotheses.

| ID | Fact | Source |
|---|---|---|
| F1 | In OpenClaw, the `## Tools` section of `AGENTS.md` is guidance and does not control tool availability. The workspace is the default working directory and not a hard sandbox. | docs.openclaw.ai/concepts/agent-workspace |
| F2 | OpenClaw skills are markdown instructions that teach the agent how and when to use tools. MCP servers are exposed to the agent as tools. | docs.openclaw.ai/tools/skills, docs.openclaw.ai/gateway/config-tools/tool-policy |
| F3 | Microsoft Graph application permissions always require administrator consent. Specific permissions exist for reading other users' authentication methods (`UserAuthenticationMethod.Read.All`), listing managed devices (`DeviceManagementManagedDevices.Read.All`) and wiping a device (`DeviceManagementManagedDevices.PrivilegedOperations.All`). | learn.microsoft.com Graph pages: auth-v2-service, authentication-list-methods, intune-devices-manageddevice-list, intune-devices-manageddevice-wipe |
| F4 | The Microsoft Graph API for Intune requires an active Intune license for the tenant. | Same Intune pages |

### Product hypotheses (to validate)

| ID | Hypothesis | Status |
|---|---|---|
| H1 | Granted API permissions do not express per-ticket or per-device scope, so some other component must | Not confirmed in the demo tenant |
| H2 | Combining individually acceptable tools can create unintended access paths | Design illustration only |
| H3 | An agent's reach follows its delegated identity's reach | Design assumption |
| H4 | Content read by the agent can steer it toward actions outside its task | Common concern, to be shown in the scenario 3 demonstration |
| H5 | Controls that decide before execution reduce unauthorized actions compared with controls that only record them | To be shown for the three scenarios only. Not a measured claim. |
| H6 | IT operations and security teams will adopt agents for support work if destructive actions stay under human control | Not tested. No user research yet. |

The demonstration can show that Vantar's design behaves as described on three scenarios. It does not establish market demand or general effectiveness.
