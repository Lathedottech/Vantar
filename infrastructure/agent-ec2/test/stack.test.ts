// C-004: the synthesized template enforces the host controls (deployment-architecture section 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { AgentEc2Stack } from "../lib/agent-ec2-stack.ts";
import { readSettings } from "../lib/config.ts";

const ACCOUNT = "000000000000";

function synth(context: Record<string, unknown> = {}): Template {
  const settings = readSettings((k) => ({ account: ACCOUNT, ...context })[k], {});
  return Template.fromStack(new AgentEc2Stack(new App(), "Test", settings));
}

const template = synth();

function rolePolicyStatements(t: Template): any[] {
  return Object.values(t.findResources("AWS::IAM::Policy")).flatMap((p: any) => p.Properties.PolicyDocument.Statement);
}

/** Statements of the inline policy attached to the role whose logical id starts with prefix. */
function statementsOf(t: Template, prefix: string): any[] {
  return Object.values(t.findResources("AWS::IAM::Policy"))
    .filter((p: any) => p.Properties.Roles.some((r: any) => String(r.Ref).startsWith(prefix)))
    .flatMap((p: any) => p.Properties.PolicyDocument.Statement);
}

test("IMDSv2 is required with hop limit 1", () => {
  template.hasResourceProperties("AWS::EC2::Instance", {
    MetadataOptions: { HttpTokens: "required", HttpPutResponseHopLimit: 1, HttpEndpoint: "enabled" },
  });
});

test("no key pair, encrypted root volume, public IP for egress without NAT", () => {
  const [instance] = Object.values(template.findResources("AWS::EC2::Instance")) as any[];
  assert.equal(instance.Properties.KeyName, undefined);
  assert.equal(instance.Properties.BlockDeviceMappings[0].Ebs.Encrypted, true);
  template.resourceCountIs("AWS::EC2::NatGateway", 0);
  template.resourceCountIs("AWS::EC2::Instance", 1);
});

test("security group has no inbound rule and only HTTPS outbound", () => {
  const groups = Object.values(template.findResources("AWS::EC2::SecurityGroup")) as any[];
  const host = groups.find((g) => g.Properties.GroupDescription.startsWith("Vantar agent host"));
  assert.ok(host);
  assert.equal(host.Properties.SecurityGroupIngress, undefined);
  assert.deepEqual(
    host.Properties.SecurityGroupEgress.map((r: any) => [r.IpProtocol, r.FromPort, r.ToPort, r.CidrIp]),
    [["tcp", 443, 443, "0.0.0.0/0"]],
  );
  template.resourceCountIs("AWS::EC2::SecurityGroupIngress", 0);
});

test("instance role allows only SSM core, its log group and assuming the Bedrock role", () => {
  template.hasResourceProperties("AWS::IAM::Role", {
    RoleName: "vantar-agent-instance-role",
    ManagedPolicyArns: [Match.objectLike({ "Fn::Join": Match.arrayWith([Match.arrayWith([Match.stringLikeRegexp("AmazonSSMManagedInstanceCore")])]) })],
  });
  const allowed = statementsOf(template, "AgentInstanceRole").filter((s) => s.Effect === "Allow");
  for (const action of allowed.flatMap((s) => [s.Action].flat())) {
    assert.match(action, /^(logs:(CreateLogStream|PutLogEvents|DescribeLogStreams)|sts:AssumeRole)$/, action);
  }
  const assume = allowed.find((s) => s.Sid === "AssumeBedrockRole");
  assert.deepEqual(assume.Resource, { "Fn::GetAtt": [Object.keys(template.findResources("AWS::IAM::Role")).find((k) => k.startsWith("AgentBedrockRole")), "Arn"] });
});

test("Bedrock role: only Bedrock invoke, trusted only by the instance role, 1-hour sessions", () => {
  const roles = template.findResources("AWS::IAM::Role");
  const [id, role] = Object.entries(roles).find(([k]) => k.startsWith("AgentBedrockRole")) as [string, any];
  const instanceRoleId = Object.keys(roles).find((k) => k.startsWith("AgentInstanceRole"));
  assert.equal(role.Properties.RoleName, "vantar-agent-bedrock-role");
  assert.equal(role.Properties.MaxSessionDuration, 3600);
  assert.equal(role.Properties.ManagedPolicyArns, undefined);
  const trust = role.Properties.AssumeRolePolicyDocument.Statement;
  assert.equal(trust.length, 1);
  assert.deepEqual(trust[0].Principal, { AWS: { "Fn::GetAtt": [instanceRoleId, "Arn"] } });
  const actions = statementsOf(template, "AgentBedrockRole").flatMap((s) => [s.Action].flat());
  for (const action of actions) assert.match(action, /^bedrock:InvokeModel(WithResponseStream)?$/, action);
  assert.ok(id);
});

test("instance role explicitly denies Secrets Manager, KMS, Lambda, API Gateway, DynamoDB, S3 and IAM", () => {
  const deny = statementsOf(template, "AgentInstanceRole").find((s) => s.Effect === "Deny");
  assert.ok(deny);
  assert.deepEqual(new Set(deny.Action), new Set(["secretsmanager:*", "kms:*", "lambda:*", "execute-api:*", "dynamodb:*", "s3:*", "iam:*"]));
  assert.equal(deny.Resource, "*");
});

test("Bedrock grant: the EU profile, and the model in its six EU regions only through that profile", () => {
  const statements = rolePolicyStatements(template).filter((s) => String(s.Sid).startsWith("Bedrock"));
  const profileArn = `arn:aws:bedrock:eu-central-1:${ACCOUNT}:inference-profile/eu.anthropic.claude-haiku-5-5`;
  const profile = statements.find((s) => s.Sid === "BedrockProfile0");
  assert.equal(profile.Resource, profileArn);
  const model = statements.find((s) => s.Sid === "BedrockModelViaProfile0");
  assert.equal(model.Resource.length, 6);
  for (const arn of model.Resource) assert.match(arn, /^arn:aws:bedrock:eu-[a-z]+-\d::foundation-model\/anthropic\.claude-haiku-5-5$/);
  assert.deepEqual(model.Condition, { StringEquals: { "bedrock:InferenceProfileArn": profileArn } });
  assert.equal(statements.length, 2, "no interim model unless asked for");
});

test("interim Haiku 4.5 grant only with -c interimModel=haiku-4-5", () => {
  const t = synth({ interimModel: "haiku-4-5" });
  const sids = rolePolicyStatements(t).map((s) => s.Sid);
  assert.ok(sids.includes("BedrockProfile1") && sids.includes("BedrockModelViaProfile1"));
  assert.throws(() => synth({ interimModel: "opus" }), /interimModel/);
});

test("settings fail closed", () => {
  assert.throws(() => readSettings(() => undefined, {}), /account/);
  assert.throws(() => synth({ region: "us-east-1" }), /eu-central-1/);
  assert.throws(() => synth({ instanceType: "m5.24xlarge" }), /instanceType/);
});

test("user data installs the Bedrock key refresher for the Bedrock role", () => {
  const [instance] = Object.values(template.findResources("AWS::EC2::Instance")) as any[];
  const script = JSON.stringify(instance.Properties.UserData);
  assert.match(script, /--role-arn arn:aws:iam::000000000000:role\/vantar-agent-bedrock-role/);
  assert.match(script, /--duration-seconds 3600/);
  assert.match(script, /OnUnitActiveSec=20min/);
  assert.match(script, /chmod 0400/);
  assert.doesNotMatch(script, /__REGION__|__ROLE_ARN__/);
});

test("user data verifies the compose download and blocks container access to IMDS", () => {
  const [instance] = Object.values(template.findResources("AWS::EC2::Instance")) as any[];
  const script = JSON.stringify(instance.Properties.UserData);
  assert.match(script, /sha256sum -c -/);
  assert.match(script, /DOCKER-USER -d 169\.254\.169\.254\/32 -j DROP/);
  assert.match(script, /no-new-privileges/);
  assert.doesNotMatch(script, /docker\.sock/);
});
