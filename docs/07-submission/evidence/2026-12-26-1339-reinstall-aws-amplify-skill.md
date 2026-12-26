# Evidence: reinstall check of the aws-amplify skill (B-005)

Captured: 2026-12-26 13:38 to 13:39 (+01:00), local machine, Windows PowerShell.
Account used: the hackathon account, through the `vantar-dev` profile (Vantar-Developer role). Account ID not shown.

Purpose: get the latest version of the skill, with the Gen 2 reference files, before building the remaining Amplify work. See entry 1 in the index for the first install on 2026-12-16.

## Commands and output (verbatim)

1. Install, as in the first record:

```
aws agent-toolkit add-skill --skill-name aws-amplify --agent kiro --region us-east-1 --profile vantar-dev --no-cli-pager
```

```
  aws-amplify is already installed (v3) at C:\Users\Bg\.kiro\skills\aws-amplify. Run "aws agent-toolkit update-skill --skill-name aws-amplify" to update, or remove it first to reinstall.
exit=0
```

2. Update, as the message above suggests:

```
aws agent-toolkit update-skill --skill-name aws-amplify --region us-east-1 --profile vantar-dev --no-cli-pager
```

```
aws-amplify is already up to date (v3).
exit=0
```

3. Installed skills (before the commands above):

```
aws agent-toolkit list-installed-skills --region us-east-1 --profile vantar-dev
```

```
{
    "skills": [
        {
            "agent": "Kiro",
            "name": "aws-amplify",
            "path": "C:\\Users\\Bg/.kiro/skills\\aws-amplify\\SKILL.md"
        }
    ]
}
```

## What is on disk

Checked in `C:\Users\Bg\.kiro\skills\aws-amplify`:

- 100 files in total.
- 19 Gen 2 reference files in `references/` (`gen2.md`, `gen2-auth-backend.md`, `gen2-auth-web.md`, `gen2-data-schema.md`, `gen2-functions.md`, `gen2-hosting.md` and others).
- `SKILL.md` last written 2026-12-16 14:28, which matches the first install.

## Result

The skill is already at the latest version (v3). No file changed on 2026-12-26, so there was nothing new to install. The Gen 2 reference files are present in this install. The note in index entry 2, "Gen 2 reference files are not in this install", does not match what is on disk now. That entry is not edited (evidence files are never edited). Later sessions should read the Gen 2 reference files from the skill.

## Notes

- No AWS resources were created or changed.
- Only the agent-toolkit CLI was used. The MCP server setup wizard (`aws configure agent-toolkit`) was not run.
