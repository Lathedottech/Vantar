# authority engine

Task A 015. Builds the Authority Context and policy facts from server data only. Pure functions, no clock, network or fs in `src`. No Microsoft call is made to resolve ownership.

  `buildAuthorityContext(input, deps)` returns `{ok:true, context, facts}` or `{ok:false, decision:"BLOCK", reason}`. It never throws. The reason is internal and must not be shown to the agent.
  Target matching uses exact string equality only (no case folding, trimming, decoding or alias lookup).
  Arguments are strict per operation. Any extra field, such as an identity or capabilities, makes the call not ok. Wipe requires `managedDeviceId` and `reason` (1 to 200 characters), matching `DeviceWipeArguments`. Get still accepts only `managedDeviceId`.
  `presentedDefinitionHash` must be a SHA 256 hex string, otherwise the result is BLOCK. Tool facts come from the integrity module (A 037); `failClosedToolFacts` is the default.
  `fixtures/registries.json` uses `FAKE ` ids because the real tenant ids are unverified (task A 009).

Test: `node   test "services/authority engine/test/*.test.ts"`

## Trust boundary

  `ok: true` means the context was built. It does not mean the action is authorized. Only the Policy Engine (A 016) produces ALLOW, REQUIRE_APPROVAL or BLOCK.
  `input.session` must come from the trusted session store (A 013), never from agent input.
  Exact matching applies at every boundary that feeds this module. Upstream normalization (case folding, trimming, decoding) is a defect.
  Follow ups for A 016: BLOCK `unresolved user` targets for anything beyond reads, hard BLOCK the `canary` class, and require `deviceOwnedByTicketOwner` for wipe.
- Tenant ids (D-071) come from server records only: `context.tenantId` from the ticket record (`delegatedIdentity.tenantId`, filled by the ticket source), `context.agentTenantId` from the agent registration (`deps.agents`), and `targetResource.tenantId` from the verified user and device registries (`deps.users`, test devices). Never from tool arguments: `tenantId` is an extra field and `strictArgs` rejects it. A missing or malformed ticket or agent tenant gives BLOCK. A user or device without a registered tenant gets no `targetResource.tenantId`, which the Policy Engine blocks. The builder does not compare tenants; `POL-engine/R-guard-tenant-mismatch` does.
