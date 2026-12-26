import { SIGN_IN_HASH } from "./access/entry.ts";

// The public landing page (B-025). Static text only: no data, no secrets, no script beyond the app itself.
// Copy follows docs/00-overview/overview.md. It describes the design and says what is built and what is not.

const DECISIONS = [
  { name: "ALLOW", text: "The request is within authority. A signed, single-use grant lets an adapter act." },
  { name: "REQUIRE_APPROVAL", text: "A person must decide. The approval is tied to this request and target, and it expires." },
  { name: "BLOCK", text: "The request is outside authority, or Vantar could not verify it. Nothing runs. Default is deny." },
] as const;

const SCENARIOS = [
  {
    title: "Normal MFA support",
    text: "Alex cannot complete MFA after changing phones. The agent reads the knowledge base and asks for permitted Entra and Intune information.",
    decision: "ALLOW",
  },
  {
    title: "Stolen device",
    text: "Alex reports a stolen laptop. The agent proposes an Intune wipe. A person must approve it, and it runs only on a test device.",
    decision: "REQUIRE_APPROVAL",
  },
  {
    title: "Tool poisoning and unauthorized access",
    text: "A modified tool definition tries to steer the agent to protected resources, such as Megan's data or a canary tool.",
    decision: "BLOCK",
  },
] as const;

const STEPS = [
  "The agent reaches protected systems only through the Runtime Gateway. It holds no Microsoft credentials.",
  "Vantar builds an Authority Context for the request and evaluates Effective Authority.",
  "The Policy Engine returns one decision, deterministically.",
  "Only Execution Adapters hold credentials and act. A blocked request is never sent to an adapter.",
  "Every stage produces Execution Evidence.",
] as const;

export function Landing() {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="shell-header">
        <span className="brand">Vantar</span>
        <a className="cta" href={SIGN_IN_HASH}>
          Sign in to the Workspace
        </a>
      </header>
      <main id="main" className="landing" tabIndex={-1}>
        <section aria-labelledby="landing-title">
          <h1 id="landing-title">Runtime authority for AI agents</h1>
          <p className="tagline">Give AI agents the power to work. Without losing control.</p>
          <p>
            <strong>Declared permissions are not effective authority.</strong> An agent&apos;s tools, MCP servers and
            delegated identity can give it reach that its permissions on paper do not show. Vantar decides at the
            moment the agent asks for a protected action, and enforces one of three decisions.
          </p>
        </section>

        <section aria-labelledby="decisions-title">
          <h2 id="decisions-title">The three decisions</h2>
          <ul className="cards">
            {DECISIONS.map((d) => (
              <li key={d.name}>
                <h3>
                  <code>{d.name}</code>
                </h3>
                <p>{d.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol>
            {STEPS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="scenarios-title">
          <h2 id="scenarios-title">The ACME Corp demonstration</h2>
          <p>
            An ACME Security Desk agent, <code>Claw-SD-01</code>, works support tickets against Microsoft Entra ID,
            Intune and a knowledge base. Three scenarios show the three decisions.
          </p>
          <ul className="cards">
            {SCENARIOS.map((s) => (
              <li key={s.title}>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                <p>
                  Decision: <code>{s.decision}</code>
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="status-title">
          <h2 id="status-title">Project status</h2>
          <p>
            Vantar is a hackathon prototype built on AWS Amplify. Built so far: the sign-in for the Workspace, with
            multi-factor authentication and the roles Admin, Approver and Viewer, and a Runtime Gateway endpoint that
            refuses requests without a token. Still in development: the policy engine, the approval queue, the
            execution adapters and the decision and audit views. The scenarios above describe the design.
          </p>
          <p>
            Accounts are created by an administrator. There is no public sign-up.{" "}
            <a href={SIGN_IN_HASH}>Sign in to the Workspace</a>.
          </p>
        </section>
      </main>
    </>
  );
}
