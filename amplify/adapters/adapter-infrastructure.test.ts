import assert from "node:assert/strict";
import { test } from "node:test";
import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { defineVantarStorage } from "../storage/vantar-storage.ts";
import { ADAPTERS, defineAdapterSecrets, wireAdapters, type AdapterName } from "./adapter-infrastructure.ts";

// B-011: synthesizes adapters, gateway, secrets and storage, then checks the CloudFormation template.
// The deployed check is the policy-simulation script (scripts/aws/simulate-adapter-iam.mjs).

interface Statement {
  Effect: string;
  Action: string | string[];
  Resource?: unknown;
}

const NAMES = Object.keys(ADAPTERS) as AdapterName[];

function synth() {
  const stack = new Stack(new App(), "TestAdapters", { env: { account: "000000000000", region: "eu-central-1" } });
  const fn = (id: string) =>
    new lambda.Function(stack, id, { runtime: lambda.Runtime.NODEJS_22_X, handler: "index.handler", code: lambda.Code.fromInline("exports.handler=async()=>({})") });
  const adapters = Object.fromEntries(NAMES.map((n) => [n, fn(`Adapter-${n}`)])) as Record<AdapterName, lambda.Function>;
  const gateway = fn("Gateway");
  const storage = defineVantarStorage(stack);
  const secrets = defineAdapterSecrets(stack);
  wireAdapters({ adapters, gateway, secrets, storage });
  const id = (c: { node: { defaultChild?: unknown } }) => stack.getLogicalId(c.node.defaultChild as never);
  return {
    template: Template.fromStack(stack),
    roleOf: (f: lambda.Function) => stack.getLogicalId(f.role?.node.defaultChild as never),
    fnId: (f: lambda.Function) => stack.getLogicalId(f.node.defaultChild as never),
    secretId: (n: AdapterName) => (secrets[n] === undefined ? undefined : id(secrets[n])),
    adapters,
    gateway,
  };
}

const s = synth();

function allowsOf(roleLogicalId: string): Statement[] {
  const out: Statement[] = [];
  for (const policy of Object.values(s.template.findResources("AWS::IAM::Policy"))) {
    const p = policy["Properties"] as { Roles: { Ref: string }[]; PolicyDocument: { Statement: Statement[] } };
    if (p.Roles.some((r) => r.Ref === roleLogicalId)) out.push(...p.PolicyDocument.Statement.filter((st) => st.Effect === "Allow"));
  }
  return out;
}
const actions = (st: Statement) => (Array.isArray(st.Action) ? st.Action : [st.Action]);
const mentions = (st: Statement, logicalId: string) => JSON.stringify(st.Resource).includes(logicalId);

test("[B-011] one secret per Microsoft registration, none for the knowledge base", () => {
  s.template.resourceCountIs("AWS::SecretsManager::Secret", 3);
  assert.equal(s.secretId("kb"), undefined);
  for (const secret of Object.values(s.template.findResources("AWS::SecretsManager::Secret"))) {
    const value = (secret["Properties"] as { SecretString?: string }).SecretString;
    assert.deepEqual(JSON.parse(value ?? "null"), { status: "EMPTY" }, "secrets are created empty");
    assert.equal(secret["DeletionPolicy"], "Retain");
  }
});

test("[B-011] no adapter can read another adapter's secret", () => {
  for (const name of NAMES) {
    const statements = allowsOf(s.roleOf(s.adapters[name]));
    for (const other of NAMES) {
      const secretId = s.secretId(other);
      if (secretId === undefined) continue;
      const reads = statements.filter((st) => mentions(st, secretId) && actions(st).some((a) => a.startsWith("secretsmanager:")));
      if (other === name) assert.deepEqual(reads.flatMap(actions), ["secretsmanager:GetSecretValue"], `${name} reads its own secret`);
      else assert.equal(reads.length, 0, `${name} reads ${other}'s secret`);
    }
    assert.ok(!statements.flatMap(actions).some((a) => a === "secretsmanager:*" || a === "*"), `${name} has no wildcard`);
  }
});

test("[B-011] adapters verify grants but can never sign one", () => {
  for (const name of NAMES) {
    const all = allowsOf(s.roleOf(s.adapters[name])).flatMap(actions);
    assert.ok(all.includes("kms:VerifyMac"), name);
    assert.ok(!all.some((a) => a === "kms:GenerateMac" || a === "kms:*"), name);
  }
});

test("[B-011] UpdateItem and DeleteItem are not granted on AuditEvent, and the table denies them", () => {
  const forbidden = ["dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem", "dynamodb:*", "*"];
  for (const f of [...Object.values(s.adapters), s.gateway]) {
    assert.ok(!allowsOf(s.roleOf(f)).flatMap(actions).some((a) => forbidden.includes(a)));
  }
  const tables = Object.values(s.template.findResources("AWS::DynamoDB::Table"));
  const audit = tables.find((t) => (t["Properties"] as { ResourcePolicy?: unknown }).ResourcePolicy !== undefined);
  assert.ok(audit, "the AuditEvent table has its deny policy");
});

test("[B-011] only the gateway role may invoke an adapter", () => {
  const adapterIds = NAMES.map((n) => s.fnId(s.adapters[n]));
  const gatewayInvokes = allowsOf(s.roleOf(s.gateway)).filter((st) => actions(st).includes("lambda:InvokeFunction"));
  for (const adapterId of adapterIds) assert.ok(gatewayInvokes.some((st) => mentions(st, adapterId)), `gateway invokes ${adapterId}`);
  for (const name of NAMES) {
    const invokes = allowsOf(s.roleOf(s.adapters[name])).filter((st) => actions(st).some((a) => a.startsWith("lambda:")));
    assert.equal(invokes.length, 0, `${name} can invoke a function`);
  }
});

test("[B-011] each adapter's function policy names only the gateway role, and there is no function URL", () => {
  s.template.resourceCountIs("AWS::Lambda::Url", 0);
  const permissions = Object.values(s.template.findResources("AWS::Lambda::Permission")).map((p) => p["Properties"] as Record<string, unknown>);
  for (const name of NAMES) {
    const fnId = s.fnId(s.adapters[name]);
    const mine = permissions.filter((p) => JSON.stringify(p["FunctionName"]).includes(fnId));
    assert.equal(mine.length, 1, `${name} has one invoke permission`);
    assert.deepEqual(mine[0]?.["Principal"], { "Fn::GetAtt": [s.roleOf(s.gateway), "Arn"] }, `${name} principal is the gateway role`);
    assert.equal(mine[0]?.["Action"], "lambda:InvokeFunction");
  }
  for (const p of permissions) assert.notEqual(p["Principal"], "*", "no public invoke permission");
});

test("[B-011] resources carry the tags the simulation script looks for", () => {
  for (const name of NAMES) {
    s.template.hasResourceProperties("AWS::Lambda::Function", { Tags: [{ Key: "vantar:adapter", Value: name }] });
  }
  s.template.hasResourceProperties("AWS::Lambda::Function", { Tags: [{ Key: "vantar:role", Value: "gateway" }] });
  s.template.hasResourceProperties("AWS::SecretsManager::Secret", { Tags: [{ Key: "vantar:adapter", Value: "intune-wipe" }] });
});
