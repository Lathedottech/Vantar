# authority-engine

Task A-015. Builds the Authority Context and policy facts from server data only. Pure functions, no clock, network or fs in `src`. No Microsoft call is made to resolve ownership.

- `buildAuthorityContext(input, deps)` returns `{ok:true, context, facts}` or `{ok:false, decision:"BLOCK", reason}`. It never throws. The reason is internal and must not be shown to the agent.
- Target matching uses exact string equality only (no case folding, trimming, decoding or alias lookup).
- Arguments are strict per operation. Any extra field, such as an identity or capabilities, makes the call not ok.
- `presentedDefinitionHash` must be a SHA-256 hex string, otherwise the result is BLOCK. Tool facts come from the integrity module (A-037); `failClosedToolFacts` is the default.
- `fixtures/registries.json` uses `FAKE-` ids because the real tenant ids are unverified (task A-009).

Test: `node --test "services/authority-engine/test/*.test.ts"`
