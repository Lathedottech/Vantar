# Engineering standards

Full standards: [coding standards](../../docs/05-engineering/coding-standards.md). Tests: [testing strategy](../../docs/05-engineering/testing-strategy.md). Review: [PR and review rules](../../docs/06-team/pr-review-guidelines.md).

## Code

- TypeScript with `strict`. No `any`. Use `unknown` at trust boundaries and validate it before use.
- Discriminated unions for decisions and states. Switches over them end with a `never` case that returns `BLOCK`.
- Pure functions in the authority path. No clock, random or network calls there. Inject them.
- No default exports. Kebab-case file names.
- Every external call has a timeout. No empty `catch`.

## Tests

- Write or update tests with the change. Authority-path changes need tests that would fail without the change.
- Tests use `FAKE-` values and never call real AWS, Microsoft or Bedrock.
- Run `npm test` and `npm run typecheck` before opening a PR.

## Git

- One task per branch. Conventional Commits, with `Refs: <task-id>`.
- Squash merge through a pull request. No direct pushes to `main`.
- Contract changes use a `contract-change` issue, and Team A approves them.
