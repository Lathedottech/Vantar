import { Authenticator } from "@aws-amplify/ui-react";
import { fetchAuthSession } from "aws-amplify/auth";
import { useEffect, useState } from "react";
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

export function AuthGate() {
  return (
    <Authenticator hideSignUp>
      {({ signOut }) => <SignedIn onSignOut={() => signOut?.()} />}
    </Authenticator>
  );
}
