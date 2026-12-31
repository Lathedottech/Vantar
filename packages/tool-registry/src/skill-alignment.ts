import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolRegistry } from "./registry.ts";

export const DEFAULT_SKILL_PATH = join(import.meta.dirname, "..", "..", "..", "agent", "sd-support", "SKILL.md");

/**
 * Tool names listed in the "## Tools" table of a SKILL.md, as exposed through MCP
 * (for example `vantar__ticket_get`). Only the first column of that table counts.
 */
export function skillToolNames(skillMarkdown: string): string[] {
  const lines = skillMarkdown.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Tools\s*$/.test(l));
  if (start < 0) throw new Error("SKILL.md has no '## Tools' section");
  const names: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const match = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

export type AlignmentResult = { ok: boolean; missingFromSkill: string[]; notInManifest: string[]; duplicates: string[] };

/** Compares SKILL.md tool names with the manifest, using the `serverKey__name` form the agent sees. */
export function checkSkillAlignment(registry: ToolRegistry, skillMarkdown: string): AlignmentResult {
  const listed = skillToolNames(skillMarkdown);
  const expected = registry.tools.map((t) => `${registry.serverKey}__${t.name}`);
  const duplicates = listed.filter((n, i) => listed.indexOf(n) !== i);
  const missingFromSkill = expected.filter((n) => !listed.includes(n));
  const notInManifest = listed.filter((n) => !expected.includes(n));
  return { ok: !duplicates.length && !missingFromSkill.length && !notInManifest.length, missingFromSkill, notInManifest, duplicates };
}

export function checkDefaultSkillAlignment(registry: ToolRegistry): AlignmentResult {
  return checkSkillAlignment(registry, readFileSync(DEFAULT_SKILL_PATH, "utf8"));
}
