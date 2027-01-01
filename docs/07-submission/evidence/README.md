# Amplify Skill evidence (B-005)

Status: started 2026-12-16. Evidence is captured while the work happens. Do not reconstruct entries after the fact (see [hackathon-strategy](../../00-overview/hackathon-strategy.md) section 4.1).

Requirement R1 (project owner brief): proof that the Amplify Skill was installed and used through the AWS Agent Toolkit. The accepted proof format is still to be verified in B-029.

## What to capture, for each step

- Date and time (local time zone stated) of the step.
- The command or action, and its full output or a screenshot.
- The AWS account and region used. Do not capture account credentials, tokens or access keys. Mask the account ID if it is shown in a screenshot.
- The session in which the skill was used (tool or client name, and the session ID if shown).
- The repository change it produced, with the commit hash once committed.

## Index

| # | Date and time | Step | Evidence file | Commit | Notes |
|---|---|---|---|---|---|
| 1 | 2026-12-16 14:28 (+01:00) | Install `aws-amplify` skill to Kiro with `aws agent-toolkit add-skill` (v3), and verify with `list-installed-skills` | [2026-12-16-1428-install-aws-amplify-skill.md](2026-12-16-1428-install-aws-amplify-skill.md) | pending | MCP server wizard not run |
| 2 | 2026-12-16 13:40 (+01:00) | Kiro session `sess_03dd5e19-...` reads `aws-amplify/SKILL.md` and answers a B-004 question on Cognito groups | [2026-12-16-1340-use-aws-amplify-skill.md](2026-12-16-1340-use-aws-amplify-skill.md) | pending | Read succeeded on the second attempt. Gen 2 reference files are not in this install. Session `sess_3ee0a80d...` did not read the skill and is not evidence. |

| 3 | 2026-12-26 13:39 (+01:00) | Reinstall check: `add-skill` reports already installed (v3), `update-skill` reports already up to date (v3). 19 Gen 2 reference files on disk | [2026-12-26-1339-reinstall-aws-amplify-skill.md](2026-12-26-1339-reinstall-aws-amplify-skill.md) | pending | Contradicts the Gen 2 note in entry 2. No resources created |
| 4 | 2026-12-26 about 13:55 (+01:00) | Kiro session `sess_b2067281-...` reads `aws-amplify/SKILL.md` and `references/gen2-hosting.md` before the B-025 landing page work | [2026-12-26-1355-use-aws-amplify-skill-b025.md](2026-12-26-1355-use-aws-amplify-skill-b025.md) | pending | Skill covers hosting, not the React code |
## Rules

- Store files in this folder. Name them `YYYY-MM-DD-HHMM-<step>.<ext>`.
- Never edit an existing evidence file. Add a new entry instead.
- Remove any secret, token or personal data before committing a file.
