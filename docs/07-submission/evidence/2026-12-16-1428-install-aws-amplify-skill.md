# Evidence: install of the aws-amplify skill (B-005)

Captured: 2026-12-16 14:28 (+01:00), local machine, Windows PowerShell.
Account used: the hackathon account, through the `vantar-dev` profile (Vantar-Developer role). Account ID masked in this record.

## Command

```
aws agent-toolkit add-skill --skill-name aws-amplify --agent kiro --region us-east-1 --profile vantar-dev
```

`us-east-1` is the only region where the toolkit catalog runs. The command creates no AWS resources.

## Output (verbatim)

```
  Installed aws-amplify (v3) to Kiro ù C:\Users\Bg/.kiro/skills.
exit=0
```

## Verification command

```
aws agent-toolkit list-installed-skills --region us-east-1 --profile vantar-dev
```

## Output (verbatim, account-free)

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

## Notes

- The skill was installed by the agent-toolkit CLI only. The MCP server setup wizard (`aws configure agent-toolkit`) was not run.
- To remove it later: `aws agent-toolkit remove-skill --skill-name aws-amplify --agent kiro` (confirm the exact command with `--help`).
