import { useEffect, type MouseEvent } from "react";
import { rolesFromGroups, type Screen } from "./access/roles.ts";
import { navFor, resolveRoute, type RouteResult } from "./access/routes.ts";

// The signed-in layout: header, role-based navigation and the current screen (B-016).
// It only displays. What a role may do is enforced by the backend, never by this component.
// It takes the session as plain props, so each role can be tested without Amplify.

export interface ShellProps {
  /** The raw cognito:groups claim of the signed-in user. */
  groups: unknown;
  /** window.location.pathname, without query or fragment. */
  pathname: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  onSignOut: () => void;
}

// Each screen is built by its own task. Until then it says so, and claims nothing.
const PLACEHOLDERS: Readonly<Record<Screen, { title: string; text: string }>> = {
  agents: { title: "Agents", text: "Agent management is not built yet (optional task B-017)." },
  decisions: { title: "Decisions", text: "The decision and runtime activity views are not built yet (task B-019)." },
  approvals: {
    title: "Approvals",
    text: "The approval queue is not built yet (task B-021). Only the Approver group will be able to approve or reject.",
  },
  audit: { title: "Audit", text: "The audit and evidence timeline is not built yet (task B-023)." },
};

function Content({ route }: { route: RouteResult }) {
  switch (route.kind) {
    case "screen": {
      const page = PLACEHOLDERS[route.screen];
      return (
        <section aria-labelledby="page-title">
          <h1 id="page-title">{page.title}</h1>
          <p>{page.text}</p>
        </section>
      );
    }
    case "forbidden":
      return (
        <section role="alert">
          <h1>No access</h1>
          <p>Your account does not have access to this page.</p>
        </section>
      );
    case "not-found":
      return (
        <section>
          <h1>Page not found</h1>
          <p>This page does not exist.</p>
        </section>
      );
    case "redirect":
      return <p>Redirecting…</p>;
    case "login":
      return (
        <section role="alert">
          <h1>Sign in required</h1>
        </section>
      );
    default: {
      const unreachable: never = route;
      void unreachable;
      return null;
    }
  }
}

export function Shell({ groups, pathname, onNavigate, onSignOut }: ShellProps) {
  const route = resolveRoute(pathname, { groups });
  const nav = navFor(groups);
  const roles = rolesFromGroups(groups);
  const redirectTo = route.kind === "redirect" ? route.to : null;

  useEffect(() => {
    if (redirectTo !== null) onNavigate(redirectTo, { replace: true });
  }, [redirectTo, onNavigate]);

  function onLinkClick(event: MouseEvent<HTMLAnchorElement>, path: string) {
    // Let the browser handle new-tab and modified clicks.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(path);
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="shell-header">
        <span className="brand">Vantar</span>
        <nav aria-label="Main">
          <ul className="nav-list">
            {nav.map((item) => (
              <li key={item.screen}>
                <a
                  href={item.path}
                  aria-current={route.kind === "screen" && route.screen === item.screen ? "page" : undefined}
                  onClick={(event) => onLinkClick(event, item.path)}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="session">
          <span className="roles">{roles.length > 0 ? roles.join(", ") : "No role"}</span>
          <button type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Content route={route} />
      </main>
    </div>
  );
}
