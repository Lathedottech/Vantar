# Grok Build + Cursor: one-week sprint to January 15 submission

Written for the Grok and Cursor sessions that continue this project after Kiro credits ended.

**Deadline:** January 15, 2027, 11:59 PM PST.
**Live URL:** https://main.dcgo7jg7xy7mh.amplifyapp.com
**Repo:** https://github.com/Lathedottech/Vantar (update your remote to this URL).
**Read first:** `docs/06-team/handover.md` (state of the project, open PRs, working rules), then `AGENTS.md` and `docs/06-team/pr-review-guidelines.md`.

---

## Tools

| Tool | Best for |
|---|---|
| **Grok Build** | Generating and editing code, writing tests, fixing bugs quickly. Use it for all implementation tasks. |
| **Grok (bot / chat)** | Architecture decisions, debugging a failing test, reviewing a PR diff you paste in, drafting a PR description. |
| **Cursor** | Editing multiple files together, refactoring, navigation. Use it when a task spans several existing files that Grok Build needs context for. |

For every coding task, tell the tool: "Read `docs/06-team/handover.md` and `AGENTS.md` first. Branch from `main`, open a PR against `main`, do not commit directly." Copy the working rules from section 1 of the handover into your first prompt.

---

## Non-negotiable rules (copy these into every first prompt)

1. Every change is a branch and a PR. No direct pushes to `main`.
2. Task IDs come from `docs/06-team/team-{a,b,c}-tasks.md`. Do not invent new ones.
3. No credentials, tokens, private keys or real tenant/user/device IDs in the repository (it is public). Test data uses `FAKE-` values.
4. Fail closed everywhere. The agent can never supply identity, tenant, capabilities, policy version, grant or tool hash.
5. Security-critical and shared-contract PRs need a Team A review before merge. Normal PRs need self-review and green CI.
6. Real device wipe stays disabled. Dry-run only.
7. Never name a PowerShell helper `Rd`, `ri`, `rm` or `del` (they are aliases of `Remove-Item` and will delete files).
8. Run `npm test`, `node scripts/checks/forbidden-paths.mjs` and `pwsh -NoProfile -File packages/contracts/scripts/validate-fixtures.ps1` before pushing.

---

## Merge the open PRs first (Day 1, ~2 hours)

**Do this before any new code.** Use `git fetch origin`, then merge in this order.

| PR | What | Class | Merge |
|---|---|---|---|
| #47 | A-025 Graph auth (reviewed, fixes applied) | security-critical | IMPORTANT: `main` has the OLD unreviewed version of graph-auth. #47 has the fixed version. Merge this first. |
| #48 | A-056 security criteria | docs | Self-review, merge. |
| #51 | C-013 KB articles | normal | Approved, merge. |
| #38 | C-002 Bedrock doc | normal | Approved, merge. |
| #34 | B-005 skill evidence | docs | Merge. |
| #26 | B-003 region and budget | docs | Merge. |
| #56 | A-042 approved execution | security-critical | Reviewed (review comment on the PR). Merge after reading the review. |
| #44 | A-004 `keyId` and `effectiveAuthority` | shared-contract | Wait for HammaBG to re-approve, then merge and tag `contracts-v0.1`. |
| #58, #59, #60, #61 | Handover, roadmap, articles | docs | Merge any time. |
| #50 | Board update | docs | Refresh statuses after the above merges, then merge. |
| **#53** | B-007 data, tables, KMS key | security-critical | Wait for Team B to fix: KMS key policy least-privilege, audit conditional put. |
| **#54** | B-011 adapter Lambdas, IAM | security-critical | CHANGES REQUESTED. Has a circular dependency that would break the deploy. Do not merge as is. |

---

## Day-by-day sprint plan

### Day 1: merge PRs, fix the remaining contract change, start the big Team B tasks

After the merges above:

1. **Wipe `reason` contract change** (Team A, ~30 min). `A-015` only accepts `managedDeviceId`; `A-030` and the contract also need `reason`. Without this, the UC-02 demo (stolen device) cannot run end to end. Open one small contract PR: add `reason` to `DeviceWipeArguments`, update the fixtures, regenerate hash vectors if needed, fix the A-015 `operations.ts` argument list and the A-030 wipe handler, add tests.

2. **B-033: Adapter framework and mock Graph** (Team B, large). This is the biggest remaining Team B blocker. B-034, B-035, B-013 and B-032 all wait on it. Start immediately after `contracts-v0.1` is tagged.

3. **B-032: Approval persistence and state machine** (Team B, large). Can start in parallel with B-033.

### Day 2: wire the pipeline into the deployed Lambda, start the persistent stores

4. **Gateway wiring** (Team A, medium). The `B-010` gateway Lambda today is a stub (format-only token check, returns 501). Wire the `A-019` pipeline (`createGatewayPipeline`) into it. Also add `loadPolicyFiles` from `services/policy-engine` so the real YAML files load. Update the Amplify backend to inject config from environment variables.

5. **B-013: Audit persistence** (Team B, large). Depends on B-007 (#53) and `contracts-v0.1`. The audit chain must use `attribute_not_exists` on the conditional put.

### Day 3: read adapters, EC2 agent host

6. **B-034: Entra and Intune read adapters** (Team B, large). Depends on B-033, B-011 (#54), A-025 (#47). Uses the `packages/graph-auth` client. Build the mock Graph first (part of B-033), then replace it with the real one once the certificate is in Secrets Manager.

7. **C-004: EC2 agent host, Docker, egress proxy** (Team C, large). The agent needs an isolated container with no direct access to Microsoft. Without this, A-022 is blocked.

### Day 4: approval API, agent wiring, status tool

8. **B-012: Approval API and real-time updates** (Team B, medium). Depends on B-032. This is what makes the human approver's click reach the gateway.

9. **C-019: Status tool and pending-approval handling** (Team C, medium). The agent needs to know when to wait for approval.

10. **A-009: Verified registries from real tenant IDs** (Team A, medium). Depends on the test VM (issue #55) and the owner's Microsoft steps. Once the real device IDs and the approver user are known, build the registry loader and replace the `FAKE-` values with verified ones. See `D-070`.

### Day 5: Workspace screens, scenario 3, first dry-run of scenario 2

11. **B-019, B-021, B-023: Decision view, approval queue, audit timeline** (Team B). Depends on B-013 and B-012.

12. **C-018, C-023: Scenario 3 package** (Team C). A poisoned tool manifest, a scripted run, the canary call. Scenario 3 needs no real Microsoft access, so record it first.

### Day 6: scenario 2 end to end, integration test

13. **Run scenario 2** (REQUIRE_APPROVAL) end to end in dry-run: ticket, wipe proposed, approval queue, approver approves with MFA, revalidation, dry-run result.

14. **A-034: Live Microsoft verification** (Team A). Depends on A-023 and B-034. Run the integration test plan from `docs/03-microsoft/integration-test-plan.md`.

### Day 7: video, article, submission

15. **Record the video** (all three scenarios, under 3 minutes, script is in `docs/07-submission/demo-script.md`).

16. **Fill in the cost section** of article 1 (`docs/07-submission/articles/01-declared-permissions.md`).

17. **Publish the three articles** on AWS Builder Center.

18. **B-028, B-030: public deployment readiness and AWS docs**.

19. **A-054: final integration and policy freeze**.

20. **Submit** on Builder Center before January 15, 11:59 PM PST.

---

## What Grok Build should NOT try to do

- Change GitHub repository settings, branch protection or Actions secrets.
- Change AWS IAM roles, KMS key policies or Secrets Manager directly (AWS console only).
- Change the Microsoft tenant, app registrations or admin consent.
- Commit real tenant IDs, user object IDs, device IDs, certificates or ARNs.
- Invent new task IDs.
- Merge PRs that have "changes requested" on them (#54).

---

## Fastest path to a working demo (if time gets short)

**Scenario 3 first.** It needs no Microsoft access, no real device and no human approver. Build C-018 and C-023, wire the pipeline into the Lambda and record. That alone shows BLOCK, tool integrity and quarantine working end to end.

**Scenario 2 second.** Dry-run only. Needs B-032, B-012, A-042 (already built), the approval queue screen (B-021). No real Microsoft call.

**Scenario 1 last.** Needs the read adapters (B-034) and the real Microsoft setup. If the tenant setup is not ready, run against the mock Graph and say so on screen.

---

## Key files for Grok/Cursor context

| File | Why |
|---|---|
| `docs/06-team/handover.md` | Full state, open PRs, owner decisions, blockers |
| `docs/06-team/task-board.md` | Current task statuses |
| `docs/06-team/team-a-tasks.md` | Team A task details |
| `docs/06-team/team-b-tasks.md` | Team B task details |
| `docs/06-team/team-c-tasks.md` | Team C task details |
| `docs/06-team/security-acceptance-criteria.md` | Review checklist for security PRs |
| `docs/07-submission/scenario-roadmap.md` | Per-scenario gaps |
| `docs/07-submission/demo-script.md` | Video script |
| `services/runtime-gateway/README.md` | Gateway contract gaps and owner decisions |
| `packages/contracts/README.md` | Contracts v0.1 status |
| `docs/01-architecture/decision-log.md` | All architecture decisions (D-001..D-074) |

---

## Owner's manual steps (you, not the AI)

These cannot be delegated:

1. Store the Entra Reader private key in Secrets Manager as `{privateKeyPem, certificatePem, thumbprintSha256}` at `vantar/dev/entra-reader/certificate`, delete local key files.
2. Add `UserAuthenticationMethod.Read.All` to `Vantar-Entra-Reader` and grant admin consent.
3. Register `Vantar-Intune-Reader` (`DeviceManagementManagedDevices.Read.All`, own certificate).
4. When the VM from issue #55 is ready: check MDM user scope includes Alex, enroll the device, snapshot, send the IDs (`managedDeviceId`, `azureADDeviceId`) privately.
5. Create the approver user, send the object ID privately.
6. After Team B and C sign off in issue #45: merge #44 and run the tagging command: `git tag contracts-v0.1 && git push origin contracts-v0.1`.
7. Upload the video, set it public, paste the link into README and the submission checklist.
8. Submit on Builder Center before January 15.
