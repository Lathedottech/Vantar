# @vantar/agent-identity

Agent tokens, ticket-bound sessions and session validation for the Vantar gateway (task A-013).
The caller presents only an agent token. The ticket and the delegated identity come from the ticket source, never from the caller.

Run the tests (Node 24, no dependencies):

    node --test packages/agent-identity/test/

Limitations:

- In-memory stores only. The `AgentStore` and `SessionStore` interfaces are ready for a DynamoDB adapter from B-007.
- Tickets come from a fixture-backed `TicketSource`.
- No `tsc` type-check yet. TypeScript runs through Node type stripping.
