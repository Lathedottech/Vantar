import { AuthGate } from "./AuthGate.tsx";

export function ConfigError() {
  return (
    <main className="config-error" role="alert">
      <h1>Vantar</h1>
      <p>The sign-in settings are missing or invalid, so sign-in is turned off.</p>
    </main>
  );
}

/** `configured` is false when amplify_outputs.json is missing or does not hold a valid user pool. */
export function App({ configured }: { configured: boolean }) {
  return configured ? <AuthGate /> : <ConfigError />;
}
