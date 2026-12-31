// All landing page copy (B-025). Claims must match what the repository really does:
// change the status text here when a part ships. The mockup is labelled as an illustration.

export const GITHUB_URL = "https://github.com/Lathedottech/Vantar";
export const APP_HREF = "#sign-in";

export const NAV_LINKS = [
  { label: "Overview", href: "#overview" },
  { label: "Demo", href: "#demo" },
  { label: "Architecture", href: "#architecture" },
  { label: "Technology", href: "#technology" },
] as const;

export const HERO = {
  eyebrow: ["AWS Amplify Hackathon", "Hackathon project"],
  titleTop: "Authority,",
  titleBottom: "Before",
  titleAccent: "Execution.",
  subtext:
    "Runtime control for AI agents. Analyze, enforce, and prove what an agent can do across your enterprise tools.",
  features: [
    { icon: "shield", title: "Control", text: "Enforce safe actions" },
    { icon: "layers", title: "Contain", text: "Limit blast radius" },
    { icon: "chart", title: "Prove", text: "Audit with evidence" },
  ],
} as const;

export const MOCKUP = {
  title: "Agent Authority Workspace",
  note: "Illustrative preview with sample data. The live Workspace views are still being built.",
  nav: ["Workspace", "Agents", "Policies", "Approvals", "Audit Log"],
  chat: [
    { who: "MEMBER", text: "Can't login to my device." },
    { who: "OPENCLAW", text: "Okay, let me check. Checking user info…" },
  ],
  alert: "Blocked MCP injection attempt – Data Exfiltration detected.",
  code: 'action: "export_vault_keys",\ntarget: "megan.bowen@acme.com"',
  results: [
    { kind: "allow", title: "ALLOW", detail: "get_user_info" },
    { kind: "approval", title: "REQUIRES APPROVAL", detail: "wipe_device" },
    { kind: "block", title: "BLOCKED", detail: "MCP Poisoning Detected" },
  ],
} as const;

export const GOVERN = {
  title: "Govern Autonomous Agents in the Real World",
  subtext: "A runtime authority layer for enterprise AI agents. From intent to action, with control, safety, and auditability.",
  cards: [
    { icon: "bolt", title: "Effective Authority", text: "Compute what an agent can really do across tools, identities, and cloud permissions." },
    { icon: "radar", title: "Blast Radius", text: "Limit the impact of actions with policies, isolation, and scoped execution." },
    { icon: "layers", title: "Capability Composition", text: "Compose and control agent capabilities across MCP, APIs, and enterprise systems." },
    { icon: "check", title: "Audit & Evidence", text: "Every decision is logged, explainable, and replayable for compliance." },
  ],
} as const;

export const ARCHITECTURE = {
  title: "Architecture",
  subtext: "A simple, modular runtime for agent authority.",
  targets: ["Entra ID", "Intune", "aws", "MCP (Tools)"],
} as const;

export const FLOW = {
  title: "How Vantar Works",
  subtext: "A clear, auditable flow from request to decision.",
  steps: [
    { icon: "search", title: "Analyze", text: "Understand the intent and context." },
    { icon: "layers", title: "Decide", text: "Allow, require approval, or block." },
    { icon: "shield", title: "Enforce", text: "Apply policy at execution time." },
    { icon: "chart", title: "Prove", text: "Log, audit, and replay with evidence." },
  ],
} as const;

export const INTEGRATIONS = {
  title: "Designed around your enterprise stack",
  names: ["aws", "Microsoft", "Entra ID", "Intune", "GitHub", "docker", "MCP"],
} as const;

export const PROJECT = {
  label: "Hackathon project",
  title: "The Project – AWS Amplify Hackathon",
  text: "Vantar is a hackathon project built on AWS Amplify. It is designed around a real agent authority workflow with policy enforcement, human approval, and audit evidence.",
  status:
    "Status: sign-in with MFA and roles is live, and the gateway endpoint is a stub. The policy engine core is built but not yet connected to the gateway. Approvals, adapters and audit views are in development.",
  badges: ["Deployed on AWS Amplify", "Agent runtime: OpenClaw", "Source code on GitHub"],
  videoBadge: "Video coming soon",
} as const;

export const CTA = {
  title: "Bring safe, governed AI agents to your organization.",
  subtext: "Run, control, and audit AI agents with confidence.",
} as const;

export const FOOTER = {
  tagline: "Runtime authority for autonomous agents.",
  columns: [
    { title: "Product", links: [["Overview", "#overview"], ["Features", "#features"], ["Demo", "#demo"]] },
    { title: "Resources", links: [["Architecture", "#architecture"], ["Technology", "#technology"], ["Documentation", `${GITHUB_URL}/tree/main/docs`]] },
    { title: "Company", links: [["About", "#hackathon"], ["Contact", `${GITHUB_URL}/issues`], ["GitHub", GITHUB_URL]] },
  ],
  legal: "© 2026 Vantar. Apache-2.0 licence.",
} as const;