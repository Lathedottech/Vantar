# A-009 Microsoft tenant verification record

Status: 2027-01-01. Public record only. **No tenant id, object id, UPN of a real person, device id, secret, token or certificate is written here.** Those values belong in a local untracked note and in `.env` (gitignored). Setup steps: [tenant-setup-guide](tenant-setup-guide.md). Requirements: [test-environment-requirements](test-environment-requirements.md).

This is the A-009 deliverable. Live facts wait on the owner after the Windows VM in issue #55 is ready. Until then every Intune write stays a labeled dry run.

## 1. Decisions closed by this task

| Item | Outcome |
|---|---|
| U1 / D-042 Intune license | **Blocked** pending owner check. Fallback: no live Intune write. |
| U2 / D-043 enrolled test device | **Blocked** pending Team B VM (#55) and owner enrollment as Alex. Fallback: labeled dry-run wipe. |
| U3 / D-044 tenant and user object ids | **Blocked** pending owner private note. Never committed. Loader refuses `FAKE-` outside tests (D-070). |
| U4 / D-045 admin consent account | **Blocked** pending owner. Needed by A-023 (also waits on B-011). |
| Wipe live or dry-run (D-038, D-023) | **Decided: labeled dry-run** for the demo and MVP. A-031 live wipe stays optional and disabled. |
| Sign-in logs for UC-01 (D-022, D-040) | **Decided: not required.** UC-01 uses account status plus authentication methods. |
| App-only Graph (D-019) | **Decided.** Vantar calls Microsoft as its own application identity. |
| Approver identity (D-072) | **Decided.** Approver is an Entra user (no admin role), mapped to the Workspace `Approver` group. Object id stays in the private note. |
| Intune RBAC / scope tags (D-046) | **Decided.** Not relied on. Vantar scopes with its own registries either way. |
| Registry seeding (D-070) | **Decided.** `loadRegistryData(..., "verified")` and `registryDataFromEnv` refuse `FAKE-` values and fail closed. |

## 2. Owner steps after the VM is ready

Do not paste the results into git, issues, pull requests or chat.

1. Confirm an Intune license is assigned in the tenant and to Alex (U1).
2. Confirm MDM user scope includes Alex.
3. Enroll `ACME-LT-884` as Alex (primary user). Snapshot after enrollment.
4. Copy privately: tenant id; Alex and Megan UPN and object id; Intune `managedDeviceId`; `azureADDeviceId`; compliance; last check-in; OS.
5. Create the approver Entra user with no admin role. Record its object id privately.
6. Note which admin account can grant Graph admin consent (U4).
7. Fill local `.env` from `.env.example` names only. Set `VANTAR_REGISTRY_VERIFIED_AT` to the UTC time of this check. Set `VANTAR_AGENT_ID` to the registered agent id (public name, not a secret).
8. Confirm in writing that the VM is not a production device.

AWS Secrets Manager ARNs and Entra app registrations are A-023, after B-011, with owner approval. This task does not create cloud resources or change the tenant.

## 3. How verified ids enter the runtime

- Tests keep using `services/authority-engine/fixtures/registries.json` (`FAKE-` values, mode `test`).
- Real runs call `registryDataFromEnv` (mode `verified`) or `loadRegistryData` on a local untracked file. Missing names, `FAKE-` prefixes, non-GUID ids, extra fields or a device owner who is not a registered user all fail closed.
- Commit `registries.verified.json` is forbidden (gitignore). Example shape only: `fixtures/registries.verified.example.json`.

## 4. What stays out of this record

Live Microsoft reads (A-034) wait on A-023 and B-034. Isolation of the agent host (A-022) waits on C-004. Live wipe (A-031) is not enabled.
