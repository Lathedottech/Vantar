// C-029 fake OpenAI-compatible model for the OpenClaw interoperability check.
// First turn: logs the tool names OpenClaw offers, then asks for one Vantar tool call.
// Second turn: logs the tool result it received and stops. No real model, no credentials.
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 3334);
const TOOL = "vantar__kb_search";
const ARGS = JSON.stringify({ query: "MFA new phone", topK: 2 });

const reply = (res, message, finish) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({
    id: "chatcmpl-c029",
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: "c029-fake",
    choices: [{ index: 0, message, finish_reason: finish }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  }));
};

createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
    res.writeHead(404);
    return res.end();
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const toolMessage = (body.messages ?? []).find((m) => m.role === "tool");
  if (toolMessage) {
    process.stdout.write(`C029 tool result: ${String(toolMessage.content)}\n`);
    return reply(res, { role: "assistant", content: `C029 observed: ${String(toolMessage.content)}` }, "stop");
  }
  const offered = (body.tools ?? []).map((t) => t.function?.name ?? t.name).sort();
  process.stdout.write(`C029 offered tools: ${JSON.stringify(offered)}\n`);
  return reply(res, {
    role: "assistant",
    content: null,
    tool_calls: [{ id: "c029-call-1", type: "function", function: { name: TOOL, arguments: ARGS } }],
  }, "tool_calls");
}).listen(port, "0.0.0.0", () => process.stdout.write(`C029 fake model on ${port}\n`));
