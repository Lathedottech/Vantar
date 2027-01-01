import { RemovalPolicy, SecretValue, Tags, type Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import { grantAuditAppend, grantGrantVerification, type VantarStorage } from "../storage/vantar-storage.ts";

// Adapter infrastructure (B-011). See docs/02-aws/adapter-infrastructure.md.
// - One secret per Microsoft registration, created empty. Team A stores each certificate key in A-023.
// - Each adapter role reads only its own secret, verifies grants (never signs), appends audit events.
// - Only the gateway may invoke an adapter, through its role. No function URL is created.

/** Adapter name, its Microsoft registration (secret), or null for the knowledge base (D-037: no credential). */
export const ADAPTERS = {
  "entra-read": "vantar-acme-entra-read",
  "intune-read": "vantar-acme-intune-read",
  "intune-wipe": "vantar-acme-intune-wipe",
  kb: null,
} as const;

export type AdapterName = keyof typeof ADAPTERS;

/** Tag keys the policy-simulation script (scripts/aws/simulate-adapter-iam.mjs) uses to find resources. */
export const TAG_ADAPTER = "vantar:adapter";
export const TAG_ROLE = "vantar:role";

export type AdapterSecrets = Partial<Record<AdapterName, secretsmanager.Secret>>;

/** Empty secrets, one per registration. The placeholder value is not a credential. */
export function defineAdapterSecrets(stack: Stack): AdapterSecrets {
  const secrets: AdapterSecrets = {};
  for (const [name, registration] of Object.entries(ADAPTERS) as [AdapterName, string | null][]) {
    if (registration === null) continue;
    const secret = new secretsmanager.Secret(stack, `AdapterSecret-${name}`, {
      description: `Certificate credential for the ${registration} registration (filled in A-023)`,
      secretStringValue: SecretValue.unsafePlainText(JSON.stringify({ status: "EMPTY" })),
      removalPolicy: RemovalPolicy.RETAIN,
    });
    Tags.of(secret).add(TAG_ADAPTER, name);
    secrets[name] = secret;
  }
  return secrets;
}

export interface AdapterWiring {
  adapters: Record<AdapterName, lambda.IFunction>;
  gateway: lambda.IFunction;
  secrets: AdapterSecrets;
  storage: VantarStorage;
}

export function wireAdapters(w: AdapterWiring): void {
  const gatewayRole = w.gateway.role;
  if (gatewayRole === undefined) throw new Error("gateway function has no role");
  Tags.of(w.gateway).add(TAG_ROLE, "gateway");

  for (const [name, fn] of Object.entries(w.adapters) as [AdapterName, lambda.IFunction][]) {
    Tags.of(fn).add(TAG_ADAPTER, name);
    grantGrantVerification(w.storage, fn);
    grantAuditAppend(w.storage, fn);

    const secret = w.secrets[name];
    if (secret !== undefined) {
      iam.Grant.addToPrincipal({ grantee: fn, actions: ["secretsmanager:GetSecretValue"], resourceArns: [secret.secretArn] });
    }

    // Identity side: the gateway role may invoke this adapter (and nothing else gets that right here).
    iam.Grant.addToPrincipal({ grantee: w.gateway, actions: ["lambda:InvokeFunction"], resourceArns: [fn.functionArn] });
    // Resource side: the function policy names the gateway role as the only invoker.
    new lambda.CfnPermission(fn.stack, `InvokeByGateway-${name}`, {
      action: "lambda:InvokeFunction",
      functionName: fn.functionArn,
      principal: gatewayRole.roleArn,
    });
  }
}
