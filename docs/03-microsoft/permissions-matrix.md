# Microsoft Permissions Matrix

Status: draft v0.1. Verified means read in Microsoft Learn on 2026-12-11. Nothing has been requested or consented.

## 1. Application permissions (proposed)

| Operation | Graph request | Least privileged application permission | Registration | Verified | Class |
|---|---|---|---|---|---|
| `entra.user.get` | `GET /users/{id or upn}` | `User.Read.All` | `vantar-acme-entra-read` | Yes (Get user) | Read |
| `entra.user.authMethods.list` | `GET /users/{id or upn}/authentication/methods` | `UserAuthenticationMethod.Read.All` | `vantar-acme-entra-read` | Yes (List methods) | Sensitive read |
| `intune.device.list` | `GET /deviceManagement/managedDevices` | `DeviceManagementManagedDevices.Read.All` | `vantar-acme-intune-read` | Yes (List managedDevices) | Read |
| `intune.device.get` | `GET /deviceManagement/managedDevices/{id}` | `DeviceManagementManagedDevices.Read.All` (assumed same as list) | `vantar-acme-intune-read` | Not verified. Get endpoint page not read. | Read |
| `intune.device.wipe` | `POST /deviceManagement/managedDevices/{id}/wipe` | `DeviceManagementManagedDevices.PrivilegedOperations.All` | `vantar-acme-intune-wipe` | Yes (wipe action) | Destructive |
| `kb.search` | Depends on KB source | Unresolved (U5) | Unresolved | No | Read |

## 2. Delegated equivalents (for comparison, not proposed)

| Operation | Delegated permission | Extra requirement |
|---|---|---|
| `entra.user.get` | `User.Read` (self only). `User.Read.All` or `User.ReadBasic.All` for other users | None beyond consent |
| `entra.user.authMethods.list` (other users) | `UserAuthenticationMethod.Read.All` | Signed-in user holds Global Reader, Authentication Administrator or Privileged Authentication Administrator. Authentication Administrator sees masked phone numbers. |
| `intune.device.list` | `DeviceManagementManagedDevices.Read.All` | Intune license and appropriate Intune role (role details not verified) |
| `intune.device.wipe` | `DeviceManagementManagedDevices.PrivilegedOperations.All` | Same |

## 3. Effective authority of the consented app versus Vantar policy

| Permission | What Microsoft grants the app | What Vantar allows `Claw-SD-01` |
|---|---|---|
| `User.Read.All` | Read every user in the tenant | Only the ticket requester. VIPs always blocked. Four fields. |
| `UserAuthenticationMethod.Read.All` | List authentication methods of every user | Only the ticket requester. Method type and registration date. |
| `DeviceManagementManagedDevices.Read.All` | Read every managed device | Only devices owned by the requester. Limited fields. |
| `DeviceManagementManagedDevices.PrivilegedOperations.All` | Perform privileged actions, including wipe, on any managed device | Wipe only on registry-listed test devices owned by the requester, after approval and revalidation. Held by a separate credential. |

## 4. Permissions deliberately not requested

| Permission | Reason |
|---|---|
| `User.ReadWrite.All`, `Directory.Read.All`, `Directory.ReadWrite.All` | Not needed. Broader than any MVP operation. |
| `UserAuthenticationMethod.ReadWrite.All` | MFA reset or method deletion is out of scope. |
| `DeviceManagementManagedDevices.ReadWrite.All` | The wipe documentation lists `PrivilegedOperations.All` as the permission for wipe. Broader write not needed. |
| `AuditLog.Read.All` (sign-in logs) | Useful for MFA diagnosis but needs separate license and review. Excluded from the MVP. |
| `DeviceManagementConfiguration.*`, `DeviceManagementApps.*` | No configuration or app management in scope. |
| `Sites.*` and similar | Decided only when the KB source is known (U5). Prefer a narrowly scoped permission if SharePoint is used. |

## 5. Review rule

Adding or changing any permission requires: an entry in this matrix, a registry entry for the operation, a policy rule, a security test in `tests/security`, and administrator re-consent.
