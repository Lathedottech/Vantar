// Local development server with a STUB pipeline. Not for deployment: it authorizes nothing,
// returns a dry-run COMPLETED result for every valid call and accepts one session token.
// Run: MCP_DEV_TOKEN=vst_<43 chars> node services/mcp-server/scripts/dev-server.ts [port] [host]
import { loadDefaultToolRegistry } from "../../../packages/tool-registry/src/index.ts";
import { createMcpHandler } from "../src/handler.ts";
import { createMcpHttpServer } from "../src/node-server.ts";
import { readDevServerConfig } from "./config.ts";

const config = readDevServerConfig();
if (!config) {
  console.error("Set MCP_DEV_TOKEN to a vst_ token with 43 base64url characters.");
  process.exit(1);
}
const { token, port, host } = config;

const handle = createMcpHandler({
  registry: loadDefaultToolRegistry(),
  sessions: { isValid: async (t) => t === token },
  pipeline: {
    async handleToolCall(request) {
      console.log(`tools/call ${request.toolId} ${request.requestId}`);
      return { requestId: request.requestId, decisionId: "dec-stub", decision: "ALLOW", state: "COMPLETED", mode: "dry-run", data: { stub: true } };
    },
  },
  onInternalError: (stage) => console.error(`internal error at ${stage}`),
});

createMcpHttpServer(handle).listen(port, host, () => console.log(`STUB MCP server on http://${host}:${port}/mcp`));
