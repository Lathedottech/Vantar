/**
 * Agent EC2 stack settings (C-004). The only module of this stack that reads the environment.
 * Values come from CDK context (`cdk synth -c key=value`) with the defaults below.
 */

export interface ModelGrant {
  /** Inference profile ID, for example eu.anthropic.claude-haiku-5-5. */
  profileId: string;
  /** Foundation model ID behind the profile, for example anthropic.claude-haiku-5-5. */
  foundationModelId: string;
  /** Destination regions of the profile, as `get-inference-profile` lists them. */
  destinationRegions: string[];
}

export interface AgentEc2Settings {
  account: string;
  region: string;
  instanceType: string;
  logRetentionDays: number;
  models: ModelGrant[];
}

/** C-002 (D-035, proposed): Claude Haiku 5.5 through the EU profile. */
export const HAIKU_5_5_EU: ModelGrant = {
  profileId: "eu.anthropic.claude-haiku-5-5",
  foundationModelId: "anthropic.claude-haiku-5-5",
  destinationRegions: ["eu-central-1", "eu-west-1", "eu-west-3", "eu-north-1", "eu-south-1", "eu-south-2"],
};

/** Interim test model while Haiku 5.5 is not enabled for the account. Enabled with -c interimModel=haiku-4-5. */
export const HAIKU_4_5_EU: ModelGrant = {
  profileId: "eu.anthropic.claude-haiku-4-5-20251001-v1:0",
  foundationModelId: "anthropic.claude-haiku-4-5-20251001-v1:0",
  destinationRegions: ["eu-central-1", "eu-west-1", "eu-west-3", "eu-north-1", "eu-south-1", "eu-south-2"],
};

const INSTANCE_TYPES = new Set(["t3.small", "t3.medium"]);

export type Context = (key: string) => unknown;

export function readSettings(context: Context, env: Record<string, string | undefined>): AgentEc2Settings {
  const account = String(context("account") ?? env.CDK_DEFAULT_ACCOUNT ?? "");
  if (!/^\d{12}$/.test(account)) throw new Error("account is required (context 'account' or CDK_DEFAULT_ACCOUNT)");

  const region = String(context("region") ?? "eu-central-1");
  if (region !== "eu-central-1") throw new Error("the agent stack is deployed in eu-central-1 only (B-003)");

  const instanceType = String(context("instanceType") ?? "t3.small");
  if (!INSTANCE_TYPES.has(instanceType)) throw new Error(`instanceType must be one of ${[...INSTANCE_TYPES].join(", ")}`);

  const models = [HAIKU_5_5_EU];
  const interim = context("interimModel");
  if (interim !== undefined) {
    if (interim !== "haiku-4-5") throw new Error("interimModel may only be haiku-4-5");
    models.push(HAIKU_4_5_EU);
  }

  return { account, region, instanceType, logRetentionDays: 14, models };
}
