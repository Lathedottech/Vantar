import assert from "node:assert/strict";
import { test } from "node:test";
import { loadDefaultToolRegistry } from "../src/registry.ts";
import { checkDefaultSkillAlignment, checkSkillAlignment, skillToolNames } from "../src/skill-alignment.ts";

const registry = loadDefaultToolRegistry();

test("SKILL.md and the manifest list the same tools", () => {
  const result = checkDefaultSkillAlignment(registry);
  assert.deepEqual(result, { ok: true, missingFromSkill: [], notInManifest: [], duplicates: [] });
});

const skill = (rows: string[]) => ["# Skill", "", "## Tools", "", "| Tool | Use |", "|---|---|", ...rows, "", "## Workflow 1", "| `vantar__not_a_tool` | ignored outside the Tools section |"].join("\n");
const allRows = () => registry.tools.map((t) => `| \`vantar__${t.name}\` | use |`);

test("only the Tools section is read", () => {
  assert.equal(skillToolNames(skill(allRows())).length, registry.tools.length);
});

test("alignment fails when SKILL.md misses a tool, names an extra one or repeats one", () => {
  const missing = checkSkillAlignment(registry, skill(allRows().slice(1)));
  assert.deepEqual(missing.missingFromSkill, ["vantar__ticket_get"]);

  const extra = checkSkillAlignment(registry, skill([...allRows(), "| `vantar__shell_exec` | run commands |"]));
  assert.deepEqual(extra.notInManifest, ["vantar__shell_exec"]);

  const unprefixed = checkSkillAlignment(registry, skill(registry.tools.map((t) => `| \`${t.name}\` | use |`)));
  assert.equal(unprefixed.ok, false);

  const repeated = checkSkillAlignment(registry, skill([...allRows(), allRows()[0]]));
  assert.deepEqual(repeated.duplicates, ["vantar__ticket_get"]);

  for (const r of [missing, extra, unprefixed, repeated]) assert.equal(r.ok, false);
});

test("a SKILL.md without a Tools section is an error", () => {
  assert.throws(() => skillToolNames("# Skill\n\nNo tools here."), /no '## Tools' section/);
});
