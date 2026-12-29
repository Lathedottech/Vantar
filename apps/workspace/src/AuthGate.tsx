import { Authenticator, useAuthenticator } from "@aws-amplify/ui-react";
import { fetchAuthSession } from "aws-amplify/auth";
import { useEffect, useState } from "react";
import { entryView } from "./access/entry.ts";
import { Landing } from "./Landing.tsx";
import { Shell } from "./Shell.tsx";
import { useBrowserPath } from "./useBrowserPath.ts";

// The only file that talks to Amplify at run time (B-016).
// Sign-in, the new-password step and the authenticator-app (TOTP) setup are handled by the Amplify
// Authenticator, because the user pool requires MFA. Self sign-up is off in the backend, so the sign-up tab is hidden.

type GroupsState = { status: "loading" } | { status: "ready"; groups: unknown };

function SignedIn({ onSignOut }: { onSignOut: () => void }) {
  const [state, setState] = useState<GroupsState>({ status: "loading" });
  const [pathname, navigate] = useBrowserPath();

  useEffect(() => {
    let cancelled = false;
    fetchAuthSession()
      .then((session) => {
        // This claim only decides what the UI shows. The backend checks the token on every request.
        const groups = session.tokens?.accessToken.payload["cognito:groups"];
        if (!cancelled) setState({ status: "ready", groups });
      })
      .catch(() => {
        // Fail closed: no groups means no screens.
        if (!cancelled) setState({ status: "ready", groups: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") return <p className="status">Loading…</p>;
  return <Shell groups={state.groups} pathname={pathname} onNavigate={navigate} onSignOut={onSignOut} />;
}

function useHash(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

// Signed-out visitors see the public landing page (B-025). The sign-in form shows only at #sign-in.
function Gate() {
  const { authStatus, signOut } = useAuthenticator((context) => [context.authStatus]);
  const hash = useHash();
  switch (entryView(authStatus, hash)) {
    case "loading":
      return <p className="status">Loading…</p>;
    case "app":
      return <SignedIn onSignOut={() => signOut()} />;
    case "sign-in":
      return <Authenticator hideSignUp />;
    case "landing":
      return <Landing />;
  }
}

export function AuthGate() {
  return (
    <Authenticator.Provider>
      <Gate />
    </Authenticator.Provider>
  );
}