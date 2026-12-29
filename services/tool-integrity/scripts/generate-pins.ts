// Writes services/tool-integrity/fixtures/approved-tool-hashes.json from the C-014 manifest.
// Run deliberately and review the diff. A manifest change alone never updates the pin.
// Run: node services/tool-integrity/scripts/generate-pins.ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadDefaultToolRegistry } from "../../../packages/tool-registry/src/registry.ts";
import { buildPinArtifact } from "../src/pins.ts";

const out = join(import.meta.dirname, "..", "fixtures", "approved-tool-hashes.json");
writeFileSync(out, JSON.stringify(buildPinArtifact(loadDefaultToolRegistry()), null, 2) + "\n");
console.log(`wrote ${out}`);
