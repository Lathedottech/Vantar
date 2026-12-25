import { SCREENS, canOpen, screensFor, type Screen } from "./roles.ts";

// Route and navigation rules for the Workspace shell (B-016).
// These decide what the UI shows. The backend enforces access (api-contracts.md section 4), so a
// hidden link is a usability choice and never a control. Every unknown input fails closed.

export const SCREEN_PATHS: Readonly<Record<Screen, string>> = {
  agents: "/agents",
  decisions: "/decisions",
  approvals: "/approvals",
  audit: "/audit",
};

export const SCREEN_LABELS: Readonly<Record<Screen, string>> = {
  agents: "Agents",
  decisions: "Decisions",
  approvals: "Approvals",
  audit: "Audit",
};

export interface NavItem {
  screen: Screen;
  label: string;
  path: string;
}

/** The signed-in user as the UI knows it. `groups` is the raw cognito:groups claim. */
export interface UiSession {
  groups: unknown;
}

export type RouteResult =
  | { kind: "login" }
  | { kind: "redirect"; to: string }
  | { kind: "screen"; screen: Screen }
  | { kind: "forbidden" }
  | { kind: "not-found" };

const SCREEN_BY_PATH: ReadonlyMap<string, Screen> = new Map(SCREENS.map((screen) => [SCREEN_PATHS[screen], screen]));

/** Navigation entries for the screens these groups may open, in a fixed order. */
export function navFor(groups: unknown): NavItem[] {
  return screensFor(groups).map((screen) => ({ screen, label: SCREEN_LABELS[screen], path: SCREEN_PATHS[screen] }));
}

/**
 * Decides what to show for a path.
 * - Signed out: always `login`, whatever the path, so the answer does not reveal which paths exist.
 * - Signed in: only an exact, case-sensitive match of a known path counts, with at most one trailing slash.
 *   Anything else (query, fragment, dot segments, encodings, backslashes, doubled slashes) is `not-found`.
 */
export function resolveRoute(pathname: unknown, session: UiSession | null | undefined): RouteResult {
  if (session === null || session === undefined) return { kind: "login" };
  if (typeof pathname !== "string") return { kind: "not-found" };

  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;

  if (path === "/") {
    const first = screensFor(session.groups)[0];
    return first === undefined ? { kind: "forbidden" } : { kind: "redirect", to: SCREEN_PATHS[first] };
  }

  const screen = SCREEN_BY_PATH.get(path);
  if (screen === undefined) return { kind: "not-found" };
  return canOpen(session.groups, screen) ? { kind: "screen", screen } : { kind: "forbidden" };
}
