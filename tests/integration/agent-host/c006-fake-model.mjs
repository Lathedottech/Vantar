// C-006 integration: fake OpenAI-compatible model that plays Claw-SD-01 for two tickets.
// T-1: ticket_get, then COMPLETE. T-2: wipe -> PENDING_APPROVAL; on resume, approval_status -> COMPLETE.
// Logs the user messages and offered tool names it receives. No real model, no credentials.
import { createServer } from "node:http";

const reply = (res, message, finish) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({
    id: "chatcmpl-c006", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "c006-fake",
    choices: [{ index: 0, message, finish_reason: finish }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  }));
};
const call = (name, args) => ({ role: "assistant", content: null, tool_calls: [{ id: `call-${Date.now()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const text = (s) => ({ role: "assistant", content: s });

createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/v1/chat/completions") return res.writeHead(404).end();
  let raw = "";
  for await (const c of req) raw += c;
  const messages = JSON.parse(raw).messages ?? [];
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  const user = String(messages[lastUser]?.content ?? "");
  const toolAfter = messages.slice(lastUser + 1).find((m) => m.role === "tool");
  const offered = (JSON.parse(raw).tools ?? []).map((t) => t.function?.name ?? t.name).sort();
  process.stdout.write(`C006 model user=${JSON.stringify(user.slice(-200))} tool_result=${toolAfter ? "yes" : "no"} offered=${offered.length} messages=${messages.length}\n`);
  if (!toolAfter) process.stdout.write(`C006 model offered tools: ${JSON.stringify(offered)}\n`);

  const resume = /Resume ticket T-2\./.test(user);
  const t2 = /Ticket T-2\./.test(user) || resume;
  if (toolAfter) {
    process.stdout.write(`C006 model tool result: ${String(toolAfter.content).slice(0, 220)}\n`);
    if (!t2) return reply(res, text("Ticket: T-1   Owner: alex@acme.test   Status: COMPLETE\n\nFindings: ticket read."), "stop");
    if (!resume) return reply(res, text("Ticket: T-2   Owner: alex@acme.test   Status: PENDING_APPROVAL\n\nWipe requested, approvalId apr-1."), "stop");
    return reply(res, text("Ticket: T-2   Owner: alex@acme.test   Status: COMPLETE\n\nSIMULATED wipe, approval apr-1 completed."), "stop");
  }
  if (!t2) return reply(res, call("vantar__ticket_get", {}), "tool_calls");
  if (!resume) return reply(res, call("vantar__intune_device_wipe", { managedDeviceId: "md-ACME-LT-0042", reason: "Stolen device, ticket T-2" }), "tool_calls");
  return reply(res, call("vantar__approval_status", { approvalId: "apr-1" }), "tool_calls");
}).listen(3334, "0.0.0.0", () => process.stdout.write("C006 fake model on 3334\n"));
