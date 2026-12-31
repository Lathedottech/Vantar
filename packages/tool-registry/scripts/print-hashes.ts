// Prints the definition hashes of the checked-in manifest, as input for Team A's pinned
// approved-hash artifact (A-037). This script does not write or update any pin.
// Run: node packages/tool-registry/scripts/print-hashes.ts
import { loadDefaultToolRegistry } from "../src/registry.ts";
import { checkDefaultSkillAlignment } from "../src/skill-alignment.ts";

const registry = loadDefaultToolRegistry();
const alignment = checkDefaultSkillAlignment(registry);
if (!alignment.ok) {
  console.error("SKILL.md and manifest differ:", JSON.stringify(alignment));
  process.exit(1);
}

console.log(JSON.stringify({
  manifestVersion: registry.manifestVersion,
  manifestHash: registry.manifestHash,
  tools: registry.tools.map((t) => ({
    toolId: t.toolId,
    operationId: t.operationId,
    riskClass: t.riskClass,
    definitionHash: t.definitionHash,
  })),
}, null, 2));
