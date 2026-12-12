# Entra ID and Microsoft Graph Integration

Status: draft v0.1. Design only. Facts and assumptions are separated in [acme-environment-architecture](acme-environment-architecture.md) section 1.

## 1. Graph authentication flow (app-only)

Microsoft documents the client credentials flow for apps that call Graph with their own identity. The credential can be a client secret, a certificate, or a federated identity credential. Application permissions always require administrator consent.

```mermaid
sequenceDiagram
    autonumber
    participant AD as Adapter Lambda
    participant SM as Secrets Manager
    participant TE as Entra token endpoint<br/>login.microsoftonline.com
    participant GR as graph.microsoft.com

    AD->>AD: verify grant (see execution lifecycle)
    AD->>SM: GetSecretValue (certificate private key), cached in the execution environment
    AD->>TE: client_credentials, signed client assertion, scope graph.microsoft.com/.default
    TE-->>AD: access token (app-only)
    AD->>GR: Graph request with bearer token
    GR-->>AD: response
```

Rules:
- Token acquisition uses a Microsoft-supported library (MSAL) at implementation time. Nothing is installed now.
- Tokens are cached in memory only. They are never logged or returned to the agent.
- The tenant ID and client ID are configuration. The private key is the only secret.
- Only adapters call the token endpoint. The agent, the gateway and the workspace do not.

## 2. Entra application registration design

Proposed registrations, one per privilege level so that a compromised credential carries only its own permissions. Names are proposals.

| Registration | Used by | Application permissions | Credential |
|---|---|---|---|
| `vantar-acme-entra-read` | `entra-graph` adapter | `User.Read.All`, `UserAuthenticationMethod.Read.All` | Certificate |
| `vantar-acme-intune-read` | `intune` adapter (read handler) | `DeviceManagementManagedDevices.Read.All` | Certificate |
| `vantar-acme-intune-wipe` | `intune` adapter (wipe handler) | `DeviceManagementManagedDevices.PrivilegedOperations.All` | Certificate |

Common settings:
- Supported account types: this organizational directory only (single tenant).
- No redirect URIs, no implicit or hybrid flows, no delegated permissions, no client secrets.
- At least two named owners (placeholders until the team assigns them).
- Permissions granted only by the admin consent step below. Any change to the permission set requires re-consent, per Microsoft's documentation.
- `User.Read.All` is the least privileged application permission for reading a user. `User.ReadBasic.All` is not available as an application permission for that call.

The `vantar-acme-intune-read` and `-wipe` split follows decision U10. If U10 resolves to a single `intune` handler, merge them only with a documented reason, because a merged registration puts wipe capability behind every read call.

## 3. What the registration grants versus what Vantar allows

Graph application permissions are tenant-wide. `User.Read.All` allows reading every user. `UserAuthenticationMethod.Read.All` allows listing the authentication methods of every user. `DeviceManagementManagedDevices.Read.All` allows reading every managed device. Graph itself will not stop a request for Megan. Scoping to the ticket's user is therefore Vantar's job (ticket binding and VIP protection in [acme-environment-architecture](acme-environment-architecture.md) section 5).

This is the thesis in practice: the registration's declared permissions are broader than the effective authority the agent should hold. Whether Microsoft-side scoping (administrative units, Intune scope tags) narrows app-only calls is unverified (U9) and is not relied on.

## 4. Delegated versus application permissions

| Aspect | Delegated | Application (proposed) |
|---|---|---|
| Identity | A signed-in user plus the app | The app alone |
| Effective access | Intersection of app consent and the user's role | Everything the consented permission covers, tenant-wide |
| Fits a backend with no user session | Poorly. Needs a stored user token or a service account. | Yes. Designed for daemons and background services. |
| Reading another user's authentication methods | Signed-in user needs a supported Entra role, such as Global Reader, Authentication Administrator or Privileged Authentication Administrator | `UserAuthenticationMethod.Read.All`, no user role |
| Intune wipe | `DeviceManagementManagedDevices.PrivilegedOperations.All` | Same permission name |
| Consent | Admin consent for high-privilege scopes | Always admin consent |
| Approver mapping | Could map an Entra approver to the call | Approver is a Vantar (Cognito) identity, recorded in audit, not an Entra identity |
| Audit in Entra | Shows the user | Shows the app registration |

Decision proposed: application permissions with certificate credentials for the MVP. Reason: the adapters are daemons, the approver identity lives in Vantar, and delegated flows would add token storage for a human account. Trade-off: broader raw permission, compensated by Vantar's resource-level policy and per-operation grants. Alternative (delegated with an approver's Entra identity for the wipe step) remains open for post-MVP.

## 5. Admin consent requirements

- Each application permission above requires tenant administrator consent. It is granted once per registration in the Entra admin center, or through the `adminconsent` endpoint.
- The consenting account must hold a role allowed to grant Graph application permissions in the tenant. Which account that is in ACME is unresolved (U4).
- After any permission change, repeat consent.
- Record the consent date, consenting account and permission list in the deployment log, not in this repository's secrets.
- Do not grant consent for `ReadWrite` variants, `Directory.*`, or any permission outside the [matrix](permissions-matrix.md).

## 6. Credential storage and rotation

| Aspect | Design |
|---|---|
| Credential type | Certificate (proposed). Client secret is permitted by Microsoft but is a shared string, so it is the fallback. A federated identity credential avoids stored secrets but needs an OIDC issuer trusted by Entra, which is not designed here. |
| Storage | One Secrets Manager secret per registration, holding the private key. The public certificate is uploaded to the registration. |
| Reader | The matching adapter role only. The IAM design is in [iam-security-model](../02-aws/iam-security-model.md). |
| Never | Source control, environment variables, logs, front-end bundles, OpenClaw host. |
| Rotation (MVP) | Manual. Add a second certificate to the registration, update the secret, verify a token request, then remove the old certificate. Overlap avoids downtime. Runbook to be written. |
| Lifetime | Short validity, for example under 6 months, chosen with the team. |
| Revocation | Remove the certificate from the registration. The adapter then fails closed with `PERMISSION_MISSING`. |
| Detection | Alarm on token request failures and on any adapter call outside an audited grant. |

## 7. Entra operations

| Operation | Graph request | Fields returned to the agent |
|---|---|---|
| `entra.user.get` | `GET /users/{id or userPrincipalName}?$select=...` | `id`, `displayName`, `userPrincipalName`, `accountEnabled`. Nothing else. |
| `entra.user.authMethods.list` | `GET /users/{id or userPrincipalName}/authentication/methods` | Method type and registration date only. No phone numbers or other identifiers. |

Notes:
- The authentication methods API is not recommended by Microsoft for iterating over the whole user population. Vantar calls it for one ticket user only.
- `lastUsedDateTime` is best effort and may be null or absent. Null does not mean never used. The adapter passes it through without interpretation.
- Whether app-only results mask phone numbers is unverified (U13). The adapter removes them either way.
