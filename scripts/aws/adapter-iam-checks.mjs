// Pure part of the B-011 policy simulation: which checks to run and how to judge them.
// The CLI wrapper (simulate-adapter-iam.mjs) discovers the deployed resources and calls IAM.

/**
 * @typedef {{ name: string, functionArn: string, roleArn: string, secretArn?: string }} Adapter
 * @typedef {{ gatewayRoleArn: string, adapters: Adapter[], auditTableArn: string, agentRoleArn?: string }} Inventory
 * @typedef {{ id: string, principal: string, principalArn: string, action: string, resource: string, resourceArn: string, expect: "allowed" | "denied", useTablePolicy?: boolean }} Check
 */

const AUDIT_CHANGES = ["dynamodb:UpdateItem", "dynamodb:DeleteItem"];

/** @param {Inventory} inv @returns {Check[]} */
export function buildChecks(inv) {
  if (!inv || typeof inv.gatewayRoleArn !== "string" || !Array.isArray(inv.adapters) || inv.adapters.length === 0) {
    throw new Error("inventory incomplete: gateway role and at least one adapter are required");
  }
  if (typeof inv.auditTableArn !== "string") throw new Error("inventory incomplete: AuditEvent table not found");
  /** @type {Check[]} */
  const checks = [];
  const add = (c) => checks.push({ ...c, id: `${c.principal} ${c.action} ${c.resource}` });

  for (const target of inv.adapters) {
    add({ principal: "gateway", principalArn: inv.gatewayRoleArn, action: "lambda:InvokeFunction", resource: target.name, resourceArn: target.functionArn, expect: "allowed" });
    if (inv.agentRoleArn) {
      add({ principal: "agent", principalArn: inv.agentRoleArn, action: "lambda:InvokeFunction", resource: target.name, resourceArn: target.functionArn, expect: "denied" });
    }
    for (const caller of inv.adapters) {
      add({ principal: caller.name, principalArn: caller.roleArn, action: "lambda:InvokeFunction", resource: target.name, resourceArn: target.functionArn, expect: "denied" });
      if (target.secretArn) {
        add({
          principal: caller.name,
          principalArn: caller.roleArn,
          action: "secretsmanager:GetSecretValue",
          resource: `secret:${target.name}`,
          resourceArn: target.secretArn,
          expect: caller.name === target.name ? "allowed" : "denied",
        });
      }
    }
  }
  for (const writer of [{ name: "gateway", roleArn: inv.gatewayRoleArn }, ...inv.adapters]) {
    for (const action of AUDIT_CHANGES) {
      add({ principal: writer.name, principalArn: writer.roleArn, action, resource: "AuditEvent", resourceArn: inv.auditTableArn, expect: "denied", useTablePolicy: true });
    }
  }
  return checks;
}

/** IAM EvalDecision is "allowed", "implicitDeny" or "explicitDeny". Anything else fails the check. */
export function judge(check, evalDecision) {
  if (evalDecision === "allowed") return check.expect === "allowed";
  if (evalDecision === "implicitDeny" || evalDecision === "explicitDeny") return check.expect === "denied";
  return false;
}

/** Markdown result log. Holds role and resource names only, never ARNs (they include the account id). */
export function renderResults(results, meta) {
  const passed = results.filter((r) => r.pass).length;
  const lines = [
    "# B-011 adapter IAM simulation results",
    "",
    `Run: ${meta.when}. Region: ${meta.region}. Tool: \`aws iam simulate-principal-policy\`. Account id not recorded.`,
    `Agent role: ${meta.agentRole ? "checked" : "not checked (no agent role exists yet, C-004)"}.`,
    "",
    `Result: ${passed} of ${results.length} checks as expected.`,
    "",
    "| Principal | Action | Resource | Expected | IAM decision | Result |",
    "|---|---|---|---|---|---|",
    ...results.map((r) => `| ${r.principal} | \`${r.action}\` | ${r.resource} | ${r.expect} | ${r.decision} | ${r.pass ? "pass" : "**FAIL**"} |`),
    "",
  ];
  return lines.join("\n");
}
