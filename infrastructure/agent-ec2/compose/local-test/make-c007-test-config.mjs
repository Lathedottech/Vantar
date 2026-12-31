// Local C-007 tool-exposure test only. Copies the real OpenClaw config and swaps ONLY the model
// provider for the C-006 fake model, which logs the tool names OpenClaw offers to the model.
// Tool policy, plugin allowlist, skills, MCP server and everything else stay as committed.
//   node local-test/make-c007-test-config.mjs   -> local-test/shared/openclaw.test.json
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url);
const cfg = JSON.parse(readFileSync(new URL("../../../../agent/sd-support/config/openclaw.json", here), "utf8"));
cfg.models = {
  mode: "replace",
  providers: {
    "c006-local": {
      baseUrl: "http://fake-model:3334/v1",
      api: "openai-completions",
      auth: "none",
      models: [{ id: "fake", name: "C-006 fake model", reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 256,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
    },
  },
};
cfg.agents.defaults.model = { primary: "c006-local/fake" };
writeFileSync(new URL("shared/openclaw.test.json", here), JSON.stringify(cfg, null, 2) + "\n");
console.log("wrote local-test/shared/openclaw.test.json");
