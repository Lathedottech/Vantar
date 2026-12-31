# Effective Authority Evaluator (A-035)

`evaluateEffectiveAuthority(context, facts)` in `src/effective-authority.ts` computes the authority a request would exercise. It takes the A-015 `AuthorityContext` and `PolicyFacts`. It is pure and deterministic, and it never throws.

## Output

```ts
{
  valid: boolean,            // false = malformed input, caller must treat as BLOCK
  reason?: string,           // fixed text, only when valid is false
  declared: { agent: string[], session: string[] },   // sorted, de-duplicated
  effective: [{ operation, resource: { type, id }, basis }],
  exceedsTicketScope: boolean,
  touchesProtectedIdentity: boolean,
  destructive: boolean,      // operation class is "destructive"
  delta: {
    declaredNotEffective: string[],        // declared capabilities this request does not use
    effectiveNotJustified: EffectivePair[] // effective pairs the ticket scope does not justify
  }
}
```

An invalid result has no effective pairs and all three flags set to `true`.

## Basis values

Evaluated in this order, first match wins:

1. `canary`: operation class is canary or the tool is a canary.
2. `unresolved-target`: the user reference did not resolve (`unresolved-user`).
3. `protected-identity`: the target is a protected identity.
4. `out-of-scope`: the target is not in the ticket scope.
5. In scope: `ticket-owner` (user targets), `owned-device` (device owned by the ticket owner), `session-seen-device` (device seen earlier in the session), `ticket-scope` (ticket, knowledge base query, approval).

`exceedsTicketScope` is true when the target is not in the ticket scope or is unresolved. The same operation therefore gives `ticket-owner` for the requester and `out-of-scope` for anyone else.

## Contract change needed

`AuthorityEvaluationPayload` has `additionalProperties: false` and no slot for effective authority. It has `capabilities`, `targetResource`, `delegatedIdentity`, `compositionResult` and `integrityResult` only. To record the result in the decision record, add an optional property, through a `contract-change` issue approved by Team A:

```json
"effectiveAuthority": {
  "type": "object",
  "required": ["effective", "exceedsTicketScope", "touchesProtectedIdentity", "destructive"],
  "properties": {
    "effective": { "type": "array", "maxItems": 20, "items": {
      "type": "object", "required": ["operation", "resource", "basis"],
      "properties": {
        "operation": { "$ref": "#/definitions/OperationId" },
        "resource": { "type": "object", "required": ["type", "id"] },
        "basis": { "type": "string", "enum": ["ticket-owner","owned-device","session-seen-device","ticket-scope","out-of-scope","protected-identity","unresolved-target","canary"] }
      },
      "additionalProperties": false } },
    "exceedsTicketScope": { "type": "boolean" },
    "touchesProtectedIdentity": { "type": "boolean" },
    "destructive": { "type": "boolean" },
    "declaredNotEffective": { "type": "array", "maxItems": 20, "items": { "type": "string", "maxLength": 64 } }
  },
  "additionalProperties": false
}
```

Until then, the result is available to the policy engine in memory only.
