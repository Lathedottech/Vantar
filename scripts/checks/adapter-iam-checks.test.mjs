import assert from "node:assert/strict";
import { test } from "node:test";
import { buildChecks, judge, renderResults } from "../aws/adapter-iam-checks.mjs";

// B-011: the policy-simulation script asks the right questions and judges the answers strictly.

const inv = {
  gatewayRoleArn: "arn:aws:iam::000000000000:role/FAKE-gateway",
  auditTableArn: "arn:aws:dynamodb:eu-central-1:000000000000:table/FAKE-AuditEventTable",
  adapters: [
    { name: "entra-read", functionArn: "arn:fn:entra", roleArn: "arn:role:entra", secretArn: "arn:secret:entra" },
    { name: "intune-wipe", functionArn: "arn:fn:wipe", roleArn: "arn:role:wipe", secretArn: "arn:secret:wipe" },
    { name: "kb", functionArn: "arn:fn:kb", roleArn: "arn:role:kb" },
  ],
};

const find = (checks, principal, action, resource) => checks.find((c) => c.principal === principal && c.action === action && c.resource === resource);

test("[B-011] the gateway must be able to invoke every adapter", () => {
  const checks = buildChecks(inv);
  for (const a of inv.adapters) assert.equal(find(checks, "gateway", "lambda:InvokeFunction", a.name)?.expect, "allowed");
});

test("[B-011] no adapter may invoke any adapter, itself included", () => {
  const checks = buildChecks(inv);
  for (const caller of inv.adapters) {
    for (const target of inv.adapters) assert.equal(find(checks, caller.name, "lambda:InvokeFunction", target.name)?.expect, "denied");
  }
});

test("[B-011] each adapter reads only its own secret", () => {
  const checks = buildChecks(inv);
  assert.equal(find(checks, "entra-read", "secretsmanager:GetSecretValue", "secret:entra-read")?.expect, "allowed");
  assert.equal(find(checks, "entra-read", "secretsmanager:GetSecretValue", "secret:intune-wipe")?.expect, "denied");
  assert.equal(find(checks, "kb", "secretsmanager:GetSecretValue", "secret:intune-wipe")?.expect, "denied");
  assert.equal(find(checks, "kb", "secretsmanager:GetSecretValue", "secret:kb"), undefined, "the KB has no secret");
});

test("[B-011] the agent is checked when its role is given", () => {
  assert.equal(buildChecks(inv).some((c) => c.principal === "agent"), false);
  const checks = buildChecks({ ...inv, agentRoleArn: "arn:role:agent" });
  for (const a of inv.adapters) assert.equal(find(checks, "agent", "lambda:InvokeFunction", a.name)?.expect, "denied");
});

test("[B-011] UpdateItem and DeleteItem on AuditEvent must be denied for gateway and adapters, with the table policy", () => {
  const checks = buildChecks(inv);
  for (const who of ["gateway", ...inv.adapters.map((a) => a.name)]) {
    for (const action of ["dynamodb:UpdateItem", "dynamodb:DeleteItem"]) {
      const c = find(checks, who, action, "AuditEvent");
      assert.equal(c?.expect, "denied");
      assert.equal(c?.useTablePolicy, true);
    }
  }
});

test("[B-011] an incomplete inventory is a setup error, not an empty pass", () => {
  assert.throws(() => buildChecks({ ...inv, adapters: [] }));
  assert.throws(() => buildChecks({ ...inv, gatewayRoleArn: undefined }));
  assert.throws(() => buildChecks({ ...inv, auditTableArn: undefined }));
});

test("[B-011] judging: only a clear allow or deny counts; errors fail", () => {
  const allowed = { expect: "allowed" };
  const denied = { expect: "denied" };
  assert.equal(judge(allowed, "allowed"), true);
  assert.equal(judge(denied, "implicitDeny"), true);
  assert.equal(judge(denied, "explicitDeny"), true);
  assert.equal(judge(denied, "allowed"), false);
  assert.equal(judge(allowed, "implicitDeny"), false);
  assert.equal(judge(denied, "error"), false);
  assert.equal(judge(denied, undefined), false);
});

test("[B-011] the result log holds names, never ARNs or the account id", () => {
  const results = buildChecks(inv).map((c) => ({ ...c, decision: "implicitDeny", pass: judge(c, "implicitDeny") }));
  const md = renderResults(results, { when: "2026-12-31 12:00 UTC", region: "eu-central-1", agentRole: false });
  assert.doesNotMatch(md, /arn:|000000000000/);
  assert.match(md, /\*\*FAIL\*\*/, "the gateway allow checks fail when IAM denies them");
});
