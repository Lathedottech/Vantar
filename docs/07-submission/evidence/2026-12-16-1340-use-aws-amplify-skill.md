# Evidence: use of the aws-amplify skill in a Kiro session (B-005)

Captured from the Kiro session record, 2026-12-16 (+01:00). Session ID: `sess_03dd5e19-adaf-48df-b143-331cf2e2ee0c`. Session title in Kiro: "Add Cognito Groups To Amplify Gen 2". Model: Claude Haiku 5.5. Workspace: `c:\Users\Bg\Vantar`.

## Prompt (verbatim, from the user)

"Read the aws-amplify skill file at C:\Users\Bg\.kiro\skills\aws-amplify\SKILL.md first, then answer: how do I add Cognito groups Admin, Approver and Viewer in an Amplify Gen 2 backend (amplify/auth/resource.ts)?"

Time: 13:40:31.

## Skill loading, in order

| Time | Event | Result |
|---|---|---|
| 13:40:38 | `read_file` with path `C:\Users\Bg.kiro\skills\...` (a typo in the prompt, a dot instead of a backslash) | Failed: "Path does not exist". |
| 13:40:41 | `read_file` with path `C:\Users\Bg\.kiro\skills\aws-amplify\SKILL.md` | Succeeded. The file content, with frontmatter `name: aws-amplify` and `version: 3`, was returned to the agent. |

The agent then reported that Gen 2 reference files (`gen2-auth-*.md`) are not present, only `SKILL.md`. It also reported that the `groups` option of `defineAuth` is not covered by the skill, and that the answer on that point comes from general Amplify Gen 2 knowledge. It said to check the code against the docs if `defineAuth` rejects it.

## What this shows and what it does not

- Shows: the Kiro session loaded the installed `aws-amplify` skill from the path where `aws agent-toolkit add-skill` put it, and the answer followed the skill's Gen 2 guidance.
- Does not show: that all Gen 2 answers came from the skill. The `groups` option came from general knowledge, and the skill's Gen 2 reference files were not available in this install (version 3 has only `SKILL.md` locally).

## Notes for the record

- The first read attempt failed because of a typo in the prompt, which the agent corrected. Both attempts are kept here.
- Earlier session `sess_3ee0a80d...` (13:32) did not read the skill. It is not evidence for B-005.
