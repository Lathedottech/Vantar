# Handover: state of Vantar and how to continue

Written for the next coding assistant (Cursor) and for the team. Read this first, then `AGENTS.md`, `docs/06-team/task-board.md`, `docs/06-team/pr-review-guidelines.md` and `docs/06-team/security-acceptance-criteria.md`.

Repository: https://github.com/Lathedottech/Vantar (moved from `ousssamarahmani/Vantar`; update your remote). Deadline: January 15, 2027, 11:59 PM PST.

## 1. Working rules (do not break these)

- Every change goes through a branch and a pull request that names its task id (`Refs: A-019`). No direct pushes to `main`. Do not invent task ids; use the ones in `docs/06-team/team-{a,b,c}-tasks.md`.
- Review classes: normal changes need self-review and green CI. Security-critical changes (authority, policy, grants, gateway, adapters, auth, IAM, KMS) and shared-contract changes need a recorded Team A review. Cross-team review only for shared interfaces.
- Do not change GitHub settings, AWS IAM or the Microsoft tenant without the owner's explicit approval.
- No credentials, tokens, private keys or real tenant, user or device ids in the repository, PRs or issues (the repo is public). Test data uses `FAKE-` values.
- Fail closed everywhere. The agent can never supply identity, tenant, capabilities, policy version, grant or tool hash.
- Real device wipe stays disabled. Dry-run only. Never grant `DeviceManagementManagedDevices.PrivilegedOperations.All`.
- Decisions go into `docs/01-architecture/decision-log.md` (D-001 to D-074 so far).

## 2. How to build and test

- Node 24, native TypeScript (erasable syntax only: no enums, namespaces or parameter properties), `node --test`.
- `npm test` runs all unit, security and adapter suites (about 775 tests). `npm run typecheck` checks `amplify/`.
- Strict type check of a package: `npx tsc --noEmit --strict --allowImportingTsExtensions --module nodenext --moduleResolution nodenext --target es2022 --skipLibCheck --types node <path>/src/index.ts`.
- Contracts: `pwsh -NoProfile -File packages/contracts/scripts/validate-fixtures.ps1` (all fixtures and hash vectors). Policies: `pwsh policies/scripts/validate-policies.ps1` (needs Python PyYAML).
- `node scripts/checks/forbidden-paths.mjs` must pass (no Microsoft hosts outside adapters, no secrets).
- CI (GitHub Actions): forbidden paths, secret scan (gitleaks CLI), lint/types/unit/audit, workspace app.
- Windows/PowerShell pitfall: never name a helper `Rd`, `ri`, `rm` or `del`; these are aliases of `Remove-Item` and have deleted files twice in this project.

## 3. What exists (merged on main)

| Area | Path | Task |
|---|---|---|
| Contracts (schema bundle, OpenAPI, fixtures, hash vectors), D-071 tenant fields | `packages/contracts` | A-003, A-004 (partly) |
| Agent identity and ticket-bound sessions | `packages/agent-identity` | A-013 |
| Authority Context, effective authority, capability composition | `services/authority-engine` | A-015, A-035, A-036 |
| Policy engine and real YAML loader (all four policies required) | `services/policy-engine`, `policies/` | A-016, A-039 |
| Grant signing and verification | `packages/grants` | A-018 |
| Tool pinning, integrity facts, canary quarantine | `services/tool-integrity` | A-037 |
| Gateway decision pipeline with stub adapters, audit chain, replay protection | `services/runtime-gateway` | A-019 |
| Blocked-never-executes proof, fuzz, adapter refusal | `tests/security` | A-052 |
| Intune wipe handler, dry-run default | `services/execution-adapters/intune` | A-030 |
| Tool registry, MCP server, vantar-link | `packages/tool-registry`, `services/mcp-server`, `apps/agent-host` | C-014, C-029, C-006 |
| Amplify backend (Cognito: admin-created users, TOTP MFA, no guest access), gateway API stub, workspace sign-in and landing page | `amplify/`, `apps/workspace` | B-004, B-010, B-016, B-025 |

Live site: `https://main.dcgo7jg7xy7mh.amplifyapp.com` (Amplify app `dcgo7jg7xy7mh`, eu-central-1, deploys on every merge to `main` through `AmplifyServiceRole-Vantar`). Account Lambda concurrency quota is 10: do not add reserved concurrency. Keep resources that reference each other in one nested stack (circular dependency broke a deploy before).

## 4. Open pull requests and what each needs

| PR | Task | Class | Needs |
|---|---|---|---|
| #56 | A-042 approved execution | security-critical | Team A review (no independent review yet). Contract gap: wipe `reason` argument, see the PR. |
| #47 | A-025 Graph auth | security-critical | Team A review done with fixes; merge. |
| #44 | A-004 `keyId` and `effectiveAuthority` | shared contract | HammaBG re-review of the fixes, then merge. |
| #48 | A-056 security criteria | docs | Self-review, merge. |
| #50 | board update | docs | Refresh statuses (A-025, A-030, A-036, A-039, A-042, A-052 moved since), merge. |
| #53 | B-007 data, tables, KMS key | security-critical (Team B) | Team B fixes: KMS key policy least privilege, audit `attribute_not_exists`. |
| #54 | B-011 adapter Lambdas, IAM | security-critical (Team B) | Changes requested: circular dependency between nested stacks (deploy blocker), secret placeholder overwrite. Do not merge as is. |
| #52, #51, #38 | C-006 on main, C-013, C-002 | Team C | Approved; merge. |
| #34, #26 | Team B docs | normal | Conflicts; Team B updates or closes. |

Suggested merge order: #47, #48, #52, #51, #38, then #44 (after HammaBG), then #56 (after review), then #50 refreshed.

## 5. Team A: what is left

| Task | Status | Next step | Blocked by |
|---|---|---|---|
| A-004 contracts v0.1 | IN_PROGRESS | Merge #44, then tag `contracts-v0.1` and mark DONE | Team B and C sign-off in issue #45 |
| A-025 Graph auth | REVIEW | Merge #47; real test with the certificate | Secrets Manager secret (owner) |
| A-042 approved execution | REVIEW | Review #56; contract change for the wipe `reason` argument | B-032 (persistence) |
| A-009 tenant verification | NOT_STARTED | Registries from verified ids (D-070), approver identity (D-072) | Test VM (issue #55), enrollment by owner, approver user |
| A-023 registrations and credentials | NOT_STARTED | Intune-read app, certificates, one secret per key | A-009, B-011 (#54) |
| A-022 agent isolation | NOT_STARTED | Verify the EC2 host isolation | C-004 |
| A-034 live Microsoft verification | NOT_STARTED | Run the integration test plan for real | A-023, B-034 |
| A-054 final integration and policy freeze | NOT_STARTED | Last task before submission | everything above |
| A-031 live wipe | OPTIONAL | Leave disabled | owner decision |

Follow-ups recorded in PR comments that are not done yet:
- Wire capability composition (A-036) and the `effectiveAuthority` audit field (D-074) into the gateway pipeline.
- Gateway: use the `KeyRing` for grant verification by `keyId` once #44 merges.
- Policy loading: the gateway must call `loadPolicyFiles` and treat a throw as BLOCK for everything.
- Contract gaps listed in `services/runtime-gateway/README.md` (12 items) and the A-042 PR.
- Persistent stores (audit, approvals, request registry, quarantine, used grants) with conditional writes: Team B (B-007, B-012, B-013, B-032).
- B-010 gateway token check is format only; real authentication arrives with the pipeline wiring.

## 6. Owner decisions still open

- U11 / D-051: quarantine scope (now: session plus agent for a canary, agent plus tool for an integrity mismatch).
- D-069: lifetimes (grant TTL 30 s in the gateway, max 300 s in grants; approval 900 s default).
- Policy version source (A-054).
- Contract change for the wipe `reason` argument (A-042 and A-030 disagree with A-015).

## 7. Owner's own steps (outside the repository)

1. Store the Entra Reader certificate as JSON `{privateKeyPem, certificatePem, thumbprintSha256}` in Secrets Manager, eu-central-1, name `vantar/dev/entra-reader/certificate`; delete local key files; send only the ARN.
2. Add `UserAuthenticationMethod.Read.All` to `Vantar-Entra-Reader`; register `Vantar-Intune-Reader` (`DeviceManagementManagedDevices.Read.All`, own certificate).
3. After the VM from issue #55 is ready: check MDM user scope, enroll the device as Alex, snapshot, note `managedDeviceId` and `azureADDeviceId` privately.
4. Create the approver user (no admin role) and record its object id privately.

## 8. Review checklist for every security-critical PR

Authority never from the agent; tenant only from ticket record, agent registration and verified registries; fail closed on every error; no secrets or tokens in logs or errors; constant-time comparisons for secrets; strict input validation with exact string matching; least-privilege IAM and KMS key policies; audit written before execution; single use for grants and approvals; tests for every rejection path. Full list: `docs/06-team/security-acceptance-criteria.md` (PR #48).

## 9. Update after the last session

- All open PRs were brought up to date with `main` (no conflicts, CI green on all).
- Warning: `main` currently contains the FIRST, unreviewed version of `packages/graph-auth` (it came in with #49, which was stacked on #47). The reviewed version with the fixes (path bound to the grant, token claim checks, deadlines, retry rules) is only in #47. Merge #47 before anything uses graph-auth.
- #56 (A-042) now has its independent review: approve with follow-ups. Open items, in this order:
  1. Bind the snapshot `toolId` into the approval digest and require `ruleIds` (B-032 must store both with the approval).
  2. A durable approval store must make the claim a conditional status or version transition that also checks `expiresAt`; write a store contract test that B-032 must pass.
  3. Adapters must honor the abort signal; add a test with an adapter that finishes after the timeout.
  4. Separation of duties: take `approverIdentity` from the authenticated session only.
- Suggested first work for the next assistant: merge order from section 4, then the A-042 follow-ups above, then wire `loadPolicyFiles`, capability composition, the `effectiveAuthority` audit field and the key ring into the gateway, then the wipe `reason` contract change so UC-02 runs end to end in dry-run.