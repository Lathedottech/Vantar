// CDK entry point for the agent host (C-004). Synth only; deploy needs the owner's go-ahead.
//   npx aws-cdk@2 synth -c account=<ACCOUNT_ID>
import { App } from "aws-cdk-lib";
import { AgentEc2Stack } from "../lib/agent-ec2-stack.ts";
import { readSettings } from "../lib/config.ts";

const app = new App();
const settings = readSettings((key) => app.node.tryGetContext(key), process.env);
new AgentEc2Stack(app, "VantarAgentEc2", settings);
