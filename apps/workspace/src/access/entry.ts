// Decides what a visitor sees first (B-025). Pure, so it is tested without Amplify.
// The landing page is public. The sign-in form appears only when the visitor asks for it.
// Anything unexpected shows the landing page, which holds no data and no actions besides a link.

export const SIGN_IN_HASH = "#sign-in";

export type EntryView = "loading" | "app" | "landing" | "sign-in";

/** `authStatus` is the Amplify Authenticator status. `hash` is window.location.hash. */
export function entryView(authStatus: unknown, hash: unknown): EntryView {
  if (authStatus === "configuring") return "loading";
  if (authStatus === "authenticated") return "app";
  if (authStatus === "unauthenticated" && hash === SIGN_IN_HASH) return "sign-in";
  return "landing";
}
