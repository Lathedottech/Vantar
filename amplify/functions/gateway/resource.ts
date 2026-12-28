import { defineFunction } from "@aws-amplify/backend";

// Runtime Gateway entry point (B-010). Stub only: it rejects calls without a
// bearer token and returns 501 for the rest. Authority decisions are added by A-019.
export const gateway = defineFunction({
  name: "vantar-gateway",
  entry: "./handler.ts",
  runtime: 22,
  timeoutSeconds: 10,
  memoryMB: 256,
});
