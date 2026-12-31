# Evidence: use of the aws-amplify skill in a Kiro session (B-025)

Captured from the Kiro session record, 2026-12-26 (+01:00), between about 13:45 and 13:55. Session ID: `sess_b2067281-c3d9-449a-890f-0aa3109a8744`. Client: Kiro IDE. Model: Claude Sonnet 5.5. Workspace: `c:\Users\Bg\Vantar`. Branch: `feat/B-025-landing-page`.

## Prompt (from the user)

"ok let's start b-025"

The user did not name the skill. The agent chose to read it because the task changes an Amplify-hosted front end.

## Skill loading, in order

| Step | Event | Result |
|---|---|---|
| 1 | `read_file` on `C:\Users\Bg\.kiro\skills\aws-amplify\SKILL.md` (first 80 lines) | Succeeded. Frontmatter `name: aws-amplify`, `version: 3`. |
| 2 | Applied the section "Gen 3 or Gen 2: Decide First" | The repository has `amplify/backend.ts` and `amplify_outputs.json`, so the project is Gen 2. The skill says to read the Gen 2 files and use only their commands. |
| 3 | Read `references/gen2-hosting.md` through the shell (first 120 lines) | Succeeded. The file exists in this install (see the reinstall record of the same day). |

## What the skill changed in the work

- It confirmed Gen 2 and told the agent to use `npx ampx` and `aws amplify`, never the Gen 3 CLI.
- `gen2-hosting.md` lists `baseDirectory` as the cause of a blank page on a wrong value (Vite uses `dist`). The existing `amplify.yml` from B-016 already uses `apps/workspace/dist`, so no change was needed.
- It states that `amplify_outputs.json` is written by the backend build. The landing page does not read it.

## What this shows and what it does not

- Shows: the session read the installed skill and its Gen 2 hosting reference before changing the front end.
- Does not show: that the landing page code came from the skill. The skill covers hosting and the backend, not React components. The component code, tests and copy were written by the agent from `docs/00-overview/overview.md`.

## Result of the session

Landing page for B-025 added on top of the B-016 branch (PR #28): `src/Landing.tsx`, `src/access/entry.ts`, an updated `src/AuthGate.tsx`, and tests. Commit hash is added to the index when committed.
