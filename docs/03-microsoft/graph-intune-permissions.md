# Graph and Intune Permissions for Real Resolution

Status: draft v0.1, 2026-12-15. Adds the per-operation view for real identity and device resolution. The permission set itself is in [permissions-matrix](permissions-matrix.md) and is not repeated. Permission names marked "verified" were read in Microsoft Learn on 2026-12-11. "Not verified" means from general knowledge, to be checked in the tenant.

## 1. Application versus delegated

Vantar's adapters are backend daemons with no signed-in user, so they use **application permissions** with certificate credentials. Delegated permissions are listed only for comparison. See [entra-graph-integration](entra-graph-integration.md) section 4 for the reasoning.

Application permissions are tenant-wide. Microsoft will not limit them to Alex. Scoping to the ticket user is Vantar's job (exact-match ticket binding, protected identities, the test-device registry).

## 2. Per operation

| Operation | Graph call | Application permission | Delegated alternative | Status |
|---|---|---|---|---|
| Resolve a user by UPN or id (tenant registry check) | `GET /users/{id or userPrincipalName}?$select=id,userPrincipalName,accountEnabled` | `User.Read.All` | `User.Read.All` or `User.ReadBasic.All` | Verified (Get user) |
| Confirm the user is a member of this tenant (not a guest) | Same call, add `userType` to `$select` | `User.Read.All` | same | Not verified: `userType` values and `#EXT#` guest UPN pattern |
| List authentication methods | `GET /users/{id}/authentication/methods` | `UserAuthenticationMethod.Read.All` | same, plus an Entra admin role | Verified |
| List devices of a user | `GET /deviceManagement/managedDevices` with the lookup method found in B-034 | `DeviceManagementManagedDevices.Read.All` | same, plus Intune role | Verified for list. Lookup method is open (D-041). |
| Get one managed device (owner, compliance, enrollment) | `GET /deviceManagement/managedDevices/{id}` with `$select` of `id,azureADDeviceId,userId,userPrincipalName,managedDeviceOwnerType,complianceState,deviceEnrollmentType,operatingSystem,lastSyncDateTime` | `DeviceManagementManagedDevices.Read.All` | same | Property names verified in the managedDevice resource. The get endpoint permission is assumed the same as list. |
| Wipe | `POST /deviceManagement/managedDevices/{id}/wipe` | `DeviceManagementManagedDevices.PrivilegedOperations.All` | same | Verified. Held only by `vantar-acme-intune-wipe`. |
| Tenant verification | The `tid` claim in the token Vantar receives, compared with `VANTAR_TENANT_ID` | none extra | none | Not verified in a real token. Avoids `GET /organization`, which needs an extra permission. |

Not requested: any `ReadWrite` permission, `Directory.*`, `AuditLog.Read.All` (sign-in logs, D-040), `DeviceManagementManagedDevices.ReadWrite.All`.

## 3. Rules for real resolution

- The agent supplies a reference only (`userRef`, `managedDeviceId`). It never supplies a tenant id, object id, ownership claim or capability. Vantar derives all of them.
- A user reference is resolved by exact UPN or object id against Graph. Zero or several matches, a malformed value, a guest, or a result whose tenant differs from `VANTAR_TENANT_ID` is rejected.
- A device is resolved by its Intune `id`. Its `userId` must equal the ticket owner's verified object id for ownership. Registry membership (test-only eligibility) is checked separately and does not imply ownership, and ownership does not imply eligibility.
- Any lookup failure, timeout, throttling past budget or unexpected shape fails closed (`BLOCK` or an adapter error). It never allows.
- Adapters return minimized facts. The authorization decision stays in the Vantar Policy Engine. An adapter never decides.

## 4. Admin consent

Application permissions always need administrator consent, and any permission change needs consent again. The consenting account is open (D-045). See [tenant-setup-guide](tenant-setup-guide.md) step 8.

## 5. Open verification items

`userType` and guest detection, the managed-device get permission, Intune scope tags or RBAC effect on app-only calls (D-046), device lookup by user (D-041), phone masking in authentication methods (D-049).
