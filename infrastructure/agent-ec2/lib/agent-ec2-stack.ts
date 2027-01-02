import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import type { StackProps } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";
import type { AgentEc2Settings, ModelGrant } from "./config.ts";

/**
 * C-004: one EC2 host for the agent runtime (deployment-architecture section 2).
 * - VPC with one public subnet, no NAT, no inbound rules, egress 443 only.
 * - IMDSv2 required with hop limit 1, so containers behind the Docker bridge cannot reach it.
 * - SSM Session Manager instead of SSH: no key pair, no port 22.
 * - Instance role: SSM core, its own log group, and assuming the Bedrock role only. Explicit deny on
 *   Secrets Manager, KMS, Lambda, API Gateway, DynamoDB, S3 and IAM.
 * - Bedrock role (C-007): Bedrock invoke on named models only. A host timer assumes it every 20 minutes
 *   and writes 1-hour keys for the OpenClaw container, which cannot reach IMDS itself.
 */
export class AgentEc2Stack extends Stack {
  readonly instance: ec2.Instance;
  readonly role: iam.Role;
  readonly bedrockRole: iam.Role;

  constructor(scope: Construct, id: string, settings: AgentEc2Settings, props: StackProps = {}) {
    super(scope, id, { ...props, env: { account: settings.account, region: settings.region } });
    Tags.of(this).add("Project", "Vantar");
    Tags.of(this).add("Component", "agent-ec2");

    const vpc = new ec2.Vpc(this, "AgentVpc", {
      ipAddresses: ec2.IpAddresses.cidr("10.40.0.0/24"),
      maxAzs: 1,
      natGateways: 0,
      subnetConfiguration: [{ name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 26 }],
      // The default security group is not attached to anything; no custom-resource Lambda is added to change it.
      restrictDefaultSecurityGroup: false,
    });

    const sg = new ec2.SecurityGroup(this, "AgentHostSg", {
      vpc,
      description: "Vantar agent host: no inbound, HTTPS out only",
      allowAllOutbound: false,
    });
    // DNS goes to the VPC resolver, which security groups do not filter. No other port is opened.
    sg.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "HTTPS to Bedrock, Vantar gateway, SSM and package mirrors");

    const logGroup = new logs.LogGroup(this, "AgentLogs", {
      logGroupName: "/vantar/agent-ec2",
      retention: settings.logRetentionDays as logs.RetentionDays,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.role = new iam.Role(this, "AgentInstanceRole", {
      roleName: "vantar-agent-instance-role",
      assumedBy: new iam.ServicePrincipal("ec2.amazonaws.com"),
      description: "Vantar agent host (C-004). SSM, own log group, assume the Bedrock role. Nothing else.",
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName("AmazonSSMManagedInstanceCore")],
    });
    this.role.addToPolicy(
      new iam.PolicyStatement({
        sid: "OwnLogGroup",
        actions: ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"],
        resources: [logGroup.logGroupArn, `${logGroup.logGroupArn}:log-stream:*`],
      }),
    );

    this.bedrockRole = new iam.Role(this, "AgentBedrockRole", {
      roleName: BEDROCK_ROLE_NAME,
      assumedBy: new iam.ArnPrincipal(this.role.roleArn),
      maxSessionDuration: Duration.hours(1),
      description: "Claw-SD-01 model access (C-007). Bedrock invoke on named models only.",
    });
    settings.models.forEach((model, i) => {
      for (const statement of bedrockStatements(model, settings, i)) this.bedrockRole.addToPolicy(statement);
    });
    this.role.addToPolicy(
      new iam.PolicyStatement({ sid: "AssumeBedrockRole", actions: ["sts:AssumeRole"], resources: [this.bedrockRole.roleArn] }),
    );
    this.role.addToPolicy(
      new iam.PolicyStatement({
        sid: "DenyOutsideAgentScope",
        effect: iam.Effect.DENY,
        actions: ["secretsmanager:*", "kms:*", "lambda:*", "execute-api:*", "dynamodb:*", "s3:*", "iam:*"],
        resources: ["*"],
      }),
    );

    this.instance = new ec2.Instance(this, "AgentHost", {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      associatePublicIpAddress: true,
      securityGroup: sg,
      role: this.role,
      instanceType: new ec2.InstanceType(settings.instanceType),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      requireImdsv2: true,
      detailedMonitoring: false,
      blockDevices: [
        { deviceName: "/dev/xvda", volume: ec2.BlockDeviceVolume.ebs(20, { encrypted: true, volumeType: ec2.EbsDeviceVolumeType.GP3 }) },
      ],
      userData: hostUserData(settings.region, logGroup.logGroupName, `arn:aws:iam::${settings.account}:role/${BEDROCK_ROLE_NAME}`),
      userDataCausesReplacement: true,
    });
    // Hop limit 1 is the control that keeps containers away from the instance credentials.
    this.instance.instance.addPropertyOverride("MetadataOptions", {
      HttpEndpoint: "enabled",
      HttpTokens: "required",
      HttpPutResponseHopLimit: 1,
      InstanceMetadataTags: "disabled",
    });

    new CfnOutput(this, "InstanceId", { value: this.instance.instanceId });
    new CfnOutput(this, "LogGroupName", { value: logGroup.logGroupName });
    new CfnOutput(this, "SessionCommand", { value: `aws ssm start-session --target ${this.instance.instanceId} --region ${settings.region}` });
  }
}

/** C-002 IAM scope: the profile, plus the foundation model in each destination region only through that profile. */
export function bedrockStatements(model: ModelGrant, settings: AgentEc2Settings, index: number): iam.PolicyStatement[] {
  const actions = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"];
  const profileArn = `arn:aws:bedrock:${settings.region}:${settings.account}:inference-profile/${model.profileId}`;
  return [
    new iam.PolicyStatement({ sid: `BedrockProfile${index}`, actions, resources: [profileArn] }),
    new iam.PolicyStatement({
      sid: `BedrockModelViaProfile${index}`,
      actions,
      resources: model.destinationRegions.map((r) => `arn:aws:bedrock:${r}::foundation-model/${model.foundationModelId}`),
      conditions: { StringEquals: { "bedrock:InferenceProfileArn": profileArn } },
    }),
  ];
}

export const BEDROCK_ROLE_NAME = "vantar-agent-bedrock-role";
const HOST_DIR = join(import.meta.dirname, "..", "host");
const COMPOSE_VERSION = "v5.8.1";
const COMPOSE_SHA256 = "cf2713394ca63900da5d00e0be12045634cea93a504e1ab2f2ae24eed7f2d359";

/** Host setup only. The compose project and secrets are installed later through SSM (README, "Deploy"). */
export function hostUserData(region: string, logGroupName: string, bedrockRoleArn: string): ec2.UserData {
  const refresher = readFileSync(join(HOST_DIR, "vantar-bedrock-credentials.sh"), "utf8")
    .replace(/\r\n/g, "\n")
    .replaceAll("__REGION__", region)
    .replaceAll("__ROLE_ARN__", bedrockRoleArn);
  const ud = ec2.UserData.forLinux();
  ud.addCommands(
    "set -euo pipefail",
    "dnf -y update --security",
    "dnf -y install docker iptables-services",
    "install -d -m 0755 /usr/local/lib/docker/cli-plugins",
    `curl -fsSL -o /usr/local/lib/docker/cli-plugins/docker-compose https://github.com/docker/compose/releases/download/${COMPOSE_VERSION}/docker-compose-linux-x86_64`,
    `echo "${COMPOSE_SHA256}  /usr/local/lib/docker/cli-plugins/docker-compose" | sha256sum -c -`,
    "chmod 0755 /usr/local/lib/docker/cli-plugins/docker-compose",
    "install -d -m 0755 /etc/docker",
    `cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "awslogs",
  "log-opts": { "awslogs-region": "${region}", "awslogs-group": "${logGroupName}", "tag": "{{.Name}}" },
  "no-new-privileges": true,
  "live-restore": true,
  "icc": false
}
EOF`,
    // Defense in depth next to hop limit 1: containers may never reach the metadata service.
    "cat > /etc/systemd/system/vantar-imds-block.service <<'EOF'",
    "[Unit]",
    "Description=Block container access to the EC2 metadata service",
    "After=docker.service",
    "Requires=docker.service",
    "[Service]",
    "Type=oneshot",
    "RemainAfterExit=yes",
    "ExecStart=/bin/sh -c 'iptables -C DOCKER-USER -d 169.254.169.254/32 -j DROP 2>/dev/null || iptables -I DOCKER-USER -d 169.254.169.254/32 -j DROP'",
    "[Install]",
    "WantedBy=multi-user.target",
    "EOF",
    "systemctl daemon-reload",
    "systemctl enable --now docker",
    "systemctl enable --now vantar-imds-block",
    "install -d -m 0750 /opt/vantar",
    // Containers run as uid 1000 (node) and read their secret files and Bedrock keys as that user.
    "install -d -m 0500 -o 1000 -g 1000 /opt/vantar/secrets /opt/vantar/bedrock",
    // C-007: short-lived Bedrock keys for OpenClaw (host/vantar-bedrock-credentials.sh).
    "cat > /usr/local/sbin/vantar-bedrock-credentials <<'VANTAR_EOF'",
    refresher.trimEnd(),
    "VANTAR_EOF",
    "chmod 0700 /usr/local/sbin/vantar-bedrock-credentials",
    "cat > /etc/systemd/system/vantar-bedrock-credentials.service <<'EOF'",
    "[Unit]",
    "Description=Refresh the Claw-SD-01 Bedrock keys",
    "[Service]",
    "Type=oneshot",
    "ExecStart=/usr/local/sbin/vantar-bedrock-credentials",
    "EOF",
    "cat > /etc/systemd/system/vantar-bedrock-credentials.timer <<'EOF'",
    "[Unit]",
    "Description=Refresh the Claw-SD-01 Bedrock keys every 20 minutes",
    "[Timer]",
    "OnBootSec=30s",
    "OnUnitActiveSec=20min",
    "[Install]",
    "WantedBy=timers.target",
    "EOF",
    "systemctl daemon-reload",
    "systemctl enable --now vantar-bedrock-credentials.timer",
  );
  return ud;
}
