import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { schema } from "./resource.ts";

// B-007: the Amplify Data models match the contracts one to one, hold no token material,
// and give signed-in users only the rights api-contracts.md section 4 lists.

const contract = JSON.parse(
  readFileSync(new URL("../../packages/contracts/schemas/vantar-contracts.schema.json", import.meta.url), "utf8"),
) as { definitions: Record<string, { properties: Record<string, unknown>; required: string[] }> };

const sdl = schema.transform().schema;

/** The `type <name> ... { fields }` block of the generated GraphQL schema. */
function typeBlock(name: string): { header: string; fields: Map<string, string> } {
  // The header can hold braces (@auth rules), so the field block is the one that opens on its own line.
  const match = new RegExp(`type ${name} ([\\s\\S]*?)\\n\\{\\n([\\s\\S]*?)\\n\\}`).exec(sdl);
  assert.ok(match, `type ${name} is in the schema`);
  const fields = new Map<string, string>();
  for (const line of (match[2] ?? "").split("\n")) {
    const field = /^\s*(\w+): (\S+)/.exec(line);
    if (field?.[1] !== undefined && field[2] !== undefined) fields.set(field[1], field[2]);
  }
  return { header: match[1] ?? "", fields };
}

function assertMatchesContract(model: string, definition: string): void {
  const { fields } = typeBlock(model);
  const def = contract.definitions[definition];
  assert.ok(def, `${definition} is in the contract`);
  assert.deepEqual([...fields.keys()].sort(), Object.keys(def.properties).sort(), `${model} fields`);
  for (const name of Object.keys(def.properties)) {
    const required = def.required.includes(name);
    assert.equal(fields.get(name)?.endsWith("!"), required, `${model}.${name} required = ${required}`);
  }
}

test("[B-007] Ticket matches the Ticket contract one to one, tenantId included (D-071)", () => {
  assertMatchesContract("Ticket", "Ticket");
});

test("[B-007] Approval matches the ApprovalRecord contract one to one", () => {
  assertMatchesContract("Approval", "ApprovalRecord");
});

test("[B-007] Agent holds no token material", () => {
  const { fields } = typeBlock("Agent");
  assert.deepEqual([...fields.keys()].sort(), ["agentId", "status", "tenantId"]);
  for (const name of fields.keys()) assert.doesNotMatch(name, /token|hash|secret|key/i, name);
});

test("[B-007] signed-in users can only read Ticket and Approval", () => {
  for (const model of ["Ticket", "Approval"]) {
    const { header } = typeBlock(model);
    const operations = [...header.matchAll(/operations: \[([^\]]*)\]/g)].map((m) => m[1]);
    assert.ok(operations.length > 0, `${model} has explicit operations`);
    for (const ops of operations) assert.equal(ops, "read", `${model} operations`);
  }
});

test("[B-007] only Admin writes Agent, and nobody deletes it", () => {
  const { header } = typeBlock("Agent");
  assert.match(header, /\{allow: groups, operations: \[create, update, read\], groups: \["Admin"\]\}/);
  assert.match(header, /\{allow: groups, operations: \[read\], groups: \["Viewer"\]\}/);
  assert.doesNotMatch(header, /delete/);
});

test("[B-007] no model is public, guest or owner based", () => {
  assert.doesNotMatch(sdl, /allow: (public|guest|private|owner)/);
});

test("[B-007] AuditEvent and Session are not AppSync models", () => {
  assert.doesNotMatch(sdl, /type (AuditEvent|Session) /);
});
