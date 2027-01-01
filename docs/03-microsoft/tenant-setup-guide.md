# Tenant Setup Guide (manual)

Status: draft v0.1, 2026-12-15. A checklist for the people who own the tenant. Nothing here is automated, and Vantar tooling must not create tenants, users, devices or enrollments. Requirements: [test-environment-requirements](test-environment-requirements.md). Permissions: [graph-intune-permissions](graph-intune-permissions.md).

Record every real value in a local, untracked file or in Secrets Manager. Do not paste real ids, UPNs of real people, device ids or secrets into git, issues, pull requests or chat.

## Steps

| # | Step | Who | Evidence to keep (outside git) | Task |
|---|---|---|---|---|
| 1 | Confirm the tenant is a dedicated test tenant with no production data. Copy the tenant id from the Entra admin center. | Tenant admin | Screenshot with ids cropped, or a private note | A-009 |
| 2 | Check Intune licensing: an active Intune license is assigned in the tenant and to the test device user. | Tenant admin | License page, no personal data | A-009 |
| 3 | Confirm the three identities exist as member accounts: Alex Wilber, Megan Bowen, and (if used) the Tier-3 Security Lead. Copy each UPN and object id. | Tenant admin | Local note | A-009 |
| 4 | Enroll one dedicated test device in Intune with Alex as primary user. Copy `managedDeviceId` (Intune) and `azureADDeviceId`. Record `complianceState`, enrollment type and last check-in. | Device owner | Local note | A-009 |
| 5 | Have a named person confirm in writing that the device is not a production device. | Security lead | Private note | A-009 |
| 6 | Optional negative-test data: a second enrolled device that will not be registered, and an external or guest user reference. | Tenant admin | Local note | A-009 |
| 7 | Create the three single-tenant app registrations with no redirect URI, no delegated permissions and no client secrets. Upload a certificate to each. | Tenant admin with Team A | Registration ids (client ids are not secrets) | A-023 |
| 8 | Add the application permissions from [graph-intune-permissions](graph-intune-permissions.md) to each registration. Grant admin consent. Repeat consent after any permission change. | Account allowed to grant consent | Consent record outside the repository | A-023 |
| 9 | Store each certificate private key in its own Secrets Manager secret. Note the secret ARNs. | Team A with B-011 infrastructure | ARNs only | A-023 |
| 10 | Fill the local test configuration with the names in `.env.example`. Keep it untracked. | Each tester | None in git | |
| 11 | Run the integration tests in [integration-test-plan](integration-test-plan.md). Without configuration they report SKIPPED. | Team A | Test report | A-034 |

## Rules for the live wipe

- No wipe request is executed during setup or tests until the team has signed off in writing on that exact device.
- Start with the authorization-only run (no destructive call), see the test plan.
- The live path (A-031) is optional. It becomes required only if steps 2 and 4 are confirmed.

## Rollback

- Disable or delete the app registration or certificate to cut Vantar's Microsoft access at once.
- Remove the device from Intune only through the tenant admin, never through Vantar.

## Open items

Public A-009 record (no secrets): [a-009-verification-record](a-009-verification-record.md). Wipe for the MVP is labeled dry-run (D-038). Admin consent account (D-045), license (D-042), device (D-043) and tenant and user ids (D-044) stay in the owner's private note until filled. Registry seeding (D-070) and approver-as-Entra-user (D-072) are decided. See the [decision log](../01-architecture/decision-log.md).
