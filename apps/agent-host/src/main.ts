// vantar-link entry point (C-006). Run: node apps/agent-host/src/main.ts
import { RunSlot } from "./active-run.ts";
import { loadConfigFromProcess } from "./config.ts";
import { createForwarder } from "./forwarder.ts";
import { createForwarderServer } from "./http.ts";
import { OpenClawChatLauncher } from "./launcher.ts";
import { Orchestrator } from "./orchestrator.ts";
import { VantarClient } from "./vantar-client.ts";

/** One JSON line per event. Callers pass ids and counts only: never tokens, arguments or report text. */
function log(event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ at: new Date().toISOString(), component: "vantar-link", event, ...fields }));
}

const config = loadConfigFromProcess();
const slot = new RunSlot();
const forward = createForwarder({ vantarMcpUrl: `${config.vantarUrl}/mcp`, slot, callerToken: config.linkToken, log });
const server = createForwarderServer(forward);
const orchestrator = new Orchestrator({
  client: new VantarClient(config.vantarUrl, config.agentId, config.agentToken),
  launcher: new OpenClawChatLauncher(config.openclawUrl, config.openclawToken, config.openclawAgent),
  slot,
  maxRunMs: config.maxRunSeconds * 1000,
  maxToolCalls: config.maxToolCalls,
  resumeMs: config.resumeSeconds * 1000,
  log,
});

let running = true;
const shutdown = () => {
  running = false;
  slot.current?.stop("TIMEOUT");
  server.close();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(config.listenPort, config.listenHost, () => log("listening", { port: config.listenPort }));

while (running) {
  let outcome = null;
  try {
    outcome = await orchestrator.tick();
  } catch (error) {
    log("tick_failed", { error: error instanceof Error ? error.message : "unknown" });
  }
  if (!outcome && running) await new Promise((r) => setTimeout(r, config.pollSeconds * 1000));
}
log("stopped");
