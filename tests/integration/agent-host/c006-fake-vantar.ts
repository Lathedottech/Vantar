// C-006 integration: fake Vantar over HTTP (real A-013 sessions, real C-029 MCP handler, scripted
// pipeline). Writes the issued agent token to a shared secret file for vantar-link. Test use only.
// Run: node tests/integration/agent-host/c006-fake-vantar.ts <secret-dir>
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { BASE, fakeVantar, ticket } from "../../../apps/agent-host/test/fake-vantar.ts";

const secretDir = process.argv[2] ?? "/shared";
const vantar = fakeVantar([ticket("T-1", "alex@acme.test"), ticket("T-2", "alex@acme.test")], {
  realTime: true,
  randomBytes: (n) => randomBytes(n),
});
writeFileSync(join(secretDir, "vantar_agent_token"), vantar.agentToken, { mode: 0o444 });

// The approver approves 3 seconds after the wipe request, so the resumed run finds it completed.
let approved = false;
setInterval(() => {
  if (!approved && vantar.pipelineCalls.some((c) => c.operation === "intune.device.wipe")) {
    approved = true;
    setTimeout(() => {
      vantar.setApprovalState("COMPLETED");
      console.log("C006 approval apr-1 resolved: COMPLETED");
    }, 3000);
  }
}, 200).unref();

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k] = v;
  const auth = headers.authorization ?? "";
  const kind = auth.startsWith("Bearer vat_") ? "agent-token" : auth.startsWith("Bearer vst_") ? "session-token" : "none";
  const reportsBefore = vantar.reports.length;
  const closesBefore = vantar.closes.length;
  const callsBefore = vantar.pipelineCalls.length;

  const out = await vantar.fetch(BASE + (req.url ?? "/"), { method: req.method, headers, body: body.length ? body : undefined });
  const outBody = Buffer.from(await out.arrayBuffer());
  res.writeHead(out.status, Object.fromEntries(out.headers.entries()));
  res.end(outBody);

  console.log(`C006 ${req.method} ${req.url} auth=${kind} -> ${out.status}`);
  for (const c of vantar.pipelineCalls.slice(callsBefore)) console.log(`C006   pipeline ${c.toolId} args=${JSON.stringify(c.arguments)}`);
  for (const r of vantar.reports.slice(reportsBefore)) console.log(`C006   report ${r.sessionId} status=${r.status} text=${JSON.stringify(r.reportText.slice(0, 80))}`);
  for (const c of vantar.closes.slice(closesBefore)) console.log(`C006   close ${c.sessionId} reason=${c.reason}`);
}).listen(3333, "0.0.0.0", () => console.log("C006 fake Vantar on 3333"));
