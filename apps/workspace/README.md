# Vantar Workspace

The web front end (task B-016). React 19, TypeScript, Vite, and Amplify UI for sign-in. It is its own npm package, with its own lock file, kept apart from the backend dependencies in the repository root.

Status: sign-in, role-based navigation and safe text rendering. The screens themselves are placeholders. They are built by B-019 (decisions), B-021 (approvals) and B-023 (audit).

## Commands

Run these from `apps/workspace`.

| Command | What it does |
|---|---|
| `npm ci` | Install exactly what the lock file says |
| `npm test` | Node tests for the logic in `test/`, then component tests in `ui-test/` |
| `npm run build` | Type check, then the production build into `dist/` |
| `npm run dev` | Local development server |

Needs Node 22.18 or newer. The tests in `test/` are TypeScript files that Node runs directly, so the logic they cover has no package dependencies.

## How it fits together

| File | Role |
|---|---|
| `src/access/roles.ts` | Which Cognito group may open which screen |
| `src/access/routes.ts` | Route guard and navigation list. Unknown input fails closed. |
| `src/text/display-text.ts` | Makes hidden and direction-changing characters visible in untrusted text |
| `src/UntrustedText.tsx` | The only way to show untrusted text |
| `src/Shell.tsx` | Layout, navigation and the current screen. Takes the session as plain props. |
| `src/AuthGate.tsx` | The only file that talks to Amplify at run time |
| `src/config/` | Reads the Cognito settings from `amplify_outputs.json` |

## Rules

- **Untrusted text** (tickets, agent reports, tool results, knowledge base articles) is shown only through `UntrustedText`. Never insert it as HTML. `test/no-raw-html.test.ts` fails the build if source code uses an HTML-insertion API.
- **The UI never decides.** Hiding a link is a usability choice. The backend enforces access on every request.
- **No inline styles or scripts.** The Content-Security-Policy in `customHttp.yml` blocks them. The header is the single source of the policy, so do not add a policy `<meta>` tag to `index.html`.
- **Cognito only, no AWS credentials in the browser.** Only the user pool is configured, with no identity pool. The policy allows connections to Cognito in `eu-central-1` only. A call to any other host is blocked, so adding one means changing `customHttp.yml`, which Team A reviews.

## Configuration

Amplify writes `amplify_outputs.json` at the repository root during the backend build. It is not in git. The build reads it if it exists, and the app then shows a configuration error instead of a sign-in form when it is missing or invalid. `amplify.yml` fails the deploy if the file is absent, so a broken configuration never replaces a working site.
