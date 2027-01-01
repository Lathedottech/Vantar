#!/usr/bin/env node
// B-011 policy simulation for the deployed adapter infrastructure. Read-only: it lists tagged resources and
// asks IAM to simulate decisions. It creates, changes and invokes nothing.
//
// Usage:
//   node scripts/aws/simulate-adapter-iam.mjs --profile vantar [--region eu-central-1] [--agent-role-arn <arn>] [--out <file.md>]
// Needs: resourcegroupstaggingapi:GetResources, lambda:GetFunctionConfiguration, dynamodb:GetResourcePolicy,
//        iam:SimulatePrincipalPolicy. The ReadOnly profile (vantar) has them; Vantar-Developer has no SimulatePrincipalPolicy.
// Exit code 0 when every check is as expected, 1 otherwise, 2 on a setup error.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildChecks, judge, renderResults } from "./adapter-iam-checks.mjs";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

const profile = arg("profile");
const region = arg("region", "eu-central-1");
const agentRoleArn = arg("agent-role-arn");
const out = arg("out");
if (!profile) {
  console.error("Missing --profile (use the ReadOnly profile, for example vantar).");
  process.exit(2);
}

function aws(args) {
  const text = execFileSync("aws", [...args, "--profile", profile, "--region", region, "--output", "json", "--no-cli-pager"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  });
  return JSON.parse(text || "{}");
}

function tagged(key) {
  const res = aws(["resourcegroupstaggingapi", "get-resources", "--tag-filters", `Key=${key}`]);
  return (res.ResourceTagMappingList ?? []).map((m) => ({
    arn: m.ResourceARN,
    value: (m.Tags ?? []).find((t) => t.Key === key)?.Value,
  }));
}

function inventory() {
  const adapterResources = tagged("vantar:adapter");
  const names = [...new Set(adapterResources.map((r) => r.value).filter(Boolean))].sort();
  const adapters = names.map((name) => {
    const functionArn = adapterResources.find((r) => r.value === name && r.arn.includes(":function:"))?.arn;
    const secretArn = adapterResources.find((r) => r.value === name && r.arn.includes(":secret:"))?.arn;
    if (!functionArn) throw new Error(`adapter ${name}: function not found`);
    const roleArn = aws(["lambda", "get-function-configuration", "--function-name", functionArn]).Role;
    return { name, functionArn, roleArn, ...(secretArn ? { secretArn } : {}) };
  });
  const gatewayArn = tagged("vantar:role").find((r) => r.value === "gateway" && r.arn.includes(":function:"))?.arn;
  if (!gatewayArn) throw new Error("gateway function not found (tag vantar:role=gateway)");
  const gatewayRoleArn = aws(["lambda", "get-function-configuration", "--function-name", gatewayArn]).Role;
  const tables = aws(["dynamodb", "list-tables"]).TableNames ?? [];
  const auditName = tables.find((t) => t.includes("AuditEventTable"));
  if (!auditName) throw new Error("AuditEvent table not found");
  const auditTableArn = aws(["dynamodb", "describe-table", "--table-name", auditName]).Table.TableArn;
  return { gatewayRoleArn, adapters, auditTableArn, ...(agentRoleArn ? { agentRoleArn } : {}) };
}

let inv;
let checks;
try {
  inv = inventory();
  checks = buildChecks(inv);
} catch (err) {
  console.error(`Setup failed: ${err instanceof Error ? err.message.split("\n")[0] : "unknown error"}`);
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), "vantar-sim-"));
const tablePolicyFile = join(dir, "audit-table-policy.json");
try {
  const policy = aws(["dynamodb", "get-resource-policy", "--resource-arn", inv.auditTableArn]).Policy;
  writeFileSync(tablePolicyFile, policy);
} catch {
  console.error("Setup failed: the AuditEvent table policy could not be read.");
  rmSync(dir, { recursive: true, force: true });
  process.exit(2);
}

const results = [];
for (const c of checks) {
  let decision = "error";
  try {
    const args = ["iam", "simulate-principal-policy", "--policy-source-arn", c.principalArn, "--action-names", c.action, "--resource-arns", c.resourceArn];
    if (c.useTablePolicy) args.push("--resource-policy", `file://${tablePolicyFile}`);
    decision = aws(args).EvaluationResults?.[0]?.EvalDecision ?? "error";
  } catch {
    decision = "error";
  }
  results.push({ ...c, decision, pass: judge(c, decision) });
  console.log(`${judge(c, decision) ? "pass" : "FAIL"}  ${c.id}  -> ${decision}`);
}
rmSync(dir, { recursive: true, force: true });

const report = renderResults(results, { when: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC", region, agentRole: Boolean(agentRoleArn) });
if (out) writeFileSync(out, report);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} of ${results.length} checks as expected.`);
process.exit(failed === 0 ? 0 : 1);
