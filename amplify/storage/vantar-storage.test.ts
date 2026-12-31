import assert from "node:assert/strict";
import { test } from "node:test";
import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import * as iam from "aws-cdk-lib/aws-iam";
import {
  AUDIT_FORBIDDEN_ACTIONS,
  defineVantarStorage,
  grantAuditAppend,
  grantAuditRead,
  grantGrantSigning,
  grantGrantVerification,
  grantSessionAccess,
} from "./vantar-storage.ts";

// B-007: synthesizes the storage stack with every Vantar role the grant functions serve,
// then checks the CloudFormation template. No AWS call.

interface Statement {
  Effect: string;
  Action: string | string[];
  Resource?: unknown;
}

function synth() {
  const stack = new Stack(new App(), "TestStorage", { env: { account: "000000000000", region: "eu-central-1" } });
  const storage = defineVantarStorage(stack);
  const role = (name: string) => new iam.Role(stack, name, { assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com") });
  const gateway = role("GatewayRole");
  const resolver = role("ApprovalResolverRole");
  const adapter = role("AdapterRole");
  const reader = role("AuditReaderRole");
  grantAuditAppend(storage, gateway);
  grantSessionAccess(storage, gateway);
  grantGrantSigning(storage, gateway);
  grantAuditAppend(storage, resolver);
  grantGrantSigning(storage, resolver);
  grantAuditAppend(storage, adapter);
  grantGrantVerification(storage, adapter);
  grantAuditRead(storage, reader);
  const template = Template.fromStack(stack);
  return { template, auditLogicalId: stack.getLogicalId(storage.auditTable.node.defaultChild as never) };
}

const { template, auditLogicalId } = synth();

/** Allow statements of every role policy, keyed by the role the policy is attached to. */
function allowsByRole(): Map<string, Statement[]> {
  const out = new Map<string, Statement[]>();
  for (const policy of Object.values(template.findResources("AWS::IAM::Policy"))) {
    const props = policy["Properties"] as { Roles: { Ref: string }[]; PolicyDocument: { Statement: Statement[] } };
    for (const r of props.Roles) {
      const list = out.get(r.Ref) ?? [];
      list.push(...props.PolicyDocument.Statement.filter((s) => s.Effect === "Allow"));
      out.set(r.Ref, list);
    }
  }
  return out;
}

const actionsOf = (statements: Statement[]) => statements.flatMap((s) => (Array.isArray(s.Action) ? s.Action : [s.Action]));
const touchesAudit = (s: Statement) => JSON.stringify(s.Resource).includes(auditLogicalId);

test("[B-007] no Vantar role is allowed to change or remove an audit event", () => {
  const roles = allowsByRole();
  assert.equal(roles.size, 4);
  for (const [role, statements] of roles) {
    for (const action of actionsOf(statements.filter(touchesAudit))) {
      assert.ok(!(AUDIT_FORBIDDEN_ACTIONS as readonly string[]).includes(action), `${role} has ${action} on AuditEvent`);
      assert.doesNotMatch(action, /\*/, `${role} has a wildcard action on AuditEvent`);
    }
  }
});

test("[B-007] the AuditEvent table policy denies item changes and deletes to every principal", () => {
  const table = template.findResources("AWS::DynamoDB::Table")[auditLogicalId];
  assert.ok(table);
  const statements = (table["Properties"] as { ResourcePolicy: { PolicyDocument: { Statement: Statement[] } } })
    .ResourcePolicy.PolicyDocument.Statement;
  assert.equal(statements.length, 1);
  const deny = statements[0] as Statement & { Principal: unknown };
  assert.equal(deny.Effect, "Deny");
  assert.deepEqual(deny.Principal, { AWS: "*" });
  // Written out here, not taken from the module, so shortening the module's list fails this test.
  for (const action of ["dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem", "dynamodb:PartiQLUpdate", "dynamodb:PartiQLDelete"]) {
    assert.ok((deny.Action as string[]).includes(action), `table policy denies ${action}`);
  }
});

test("[B-007] AuditEvent: request chain key, encrypted, recoverable, protected and kept", () => {
  const table = template.findResources("AWS::DynamoDB::Table")[auditLogicalId];
  assert.ok(table);
  assert.equal(table["DeletionPolicy"], "Retain");
  const p = table["Properties"] as Record<string, unknown>;
  assert.deepEqual(p["KeySchema"], [
    { AttributeName: "requestId", KeyType: "HASH" },
    { AttributeName: "sequence", KeyType: "RANGE" },
  ]);
  assert.equal(p["BillingMode"], "PAY_PER_REQUEST");
  assert.equal(p["DeletionProtectionEnabled"], true);
  assert.deepEqual(p["PointInTimeRecoverySpecification"], { PointInTimeRecoveryEnabled: true });
  assert.deepEqual(p["SSESpecification"], { SSEEnabled: true });
});

test("[B-007] Session: on demand, encrypted, expires by TTL", () => {
  const tables = Object.entries(template.findResources("AWS::DynamoDB::Table")).filter(([id]) => id !== auditLogicalId);
  assert.equal(tables.length, 1);
  const p = (tables[0]?.[1] ?? {})["Properties"] as Record<string, unknown>;
  assert.deepEqual(p["KeySchema"], [{ AttributeName: "sessionId", KeyType: "HASH" }]);
  assert.equal(p["BillingMode"], "PAY_PER_REQUEST");
  assert.deepEqual(p["SSESpecification"], { SSEEnabled: true });
  assert.deepEqual(p["TimeToLiveSpecification"], { AttributeName: "ttl", Enabled: true });
});

test("[B-007] grant key is an HMAC key; adapters can verify but never sign", () => {
  template.hasResourceProperties("AWS::KMS::Key", { KeySpec: "HMAC_256", KeyUsage: "GENERATE_VERIFY_MAC" });
  const roles = allowsByRole();
  const adapterRole = [...roles.keys()].find((r) => r.startsWith("AdapterRole"));
  assert.ok(adapterRole);
  const adapterActions = actionsOf(roles.get(adapterRole) ?? []);
  assert.ok(adapterActions.includes("kms:VerifyMac"));
  assert.ok(!adapterActions.some((a) => a === "kms:GenerateMac" || a === "kms:*"));
});

test("[B-007] audit writers: PutItem is their only write, plus Query for the chain head; the reader gets no write", () => {
  const roles = allowsByRole();
  for (const [role, statements] of roles) {
    const audit = actionsOf(statements.filter(touchesAudit));
    if (role.startsWith("AuditReaderRole")) assert.deepEqual([...audit].sort(), ["dynamodb:GetItem", "dynamodb:Query"]);
    else assert.deepEqual([...audit].sort(), ["dynamodb:PutItem", "dynamodb:Query"], role);
  }
});
