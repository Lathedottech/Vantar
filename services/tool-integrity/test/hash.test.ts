import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadDefaultToolRegistry } from "../../../packages/tool-registry/src/registry.ts";
import { buildPinArtifact, hashToolDefinition, loadPins } from "../src/index.ts";

const DEF = {
  name: "fake_tool",
  description: "FAKE description",
  inputSchema: { type: "object", properties: { q: { type: "string", maxLength: 10 } }, required: ["q"], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  version: 1,
};
const H = "b576ac5b2414af48df81950816b3669e0c250be9660ac0c61a5b0eb5a88318c9";

test("fixed vector for a FAKE definition", () => {
  assert.equal(hashToolDefinition(DEF), H);
});
test("changed description, schema or name changes the hash (fixed vectors)", () => {
  assert.equal(hashToolDefinition({ ...DEF, description: "FAKE description!" }), "ac5a7221a0e1e17022646cf81cf1019f123a587f258086a284fb5d136ebf0e55");
  assert.equal(hashToolDefinition({ ...DEF, name: "fake_tool2" }), "754029d6a6a225256e3718a496fcf3e5fa31a33ca81a9bde9d20dfe2007f8618");
  assert.equal(
    hashToolDefinition({ ...DEF, inputSchema: { ...DEF.inputSchema, additionalProperties: true } }),
    "efea43693a22a17d7b1ad4bc6f826d40213ee2f1b4d2b8f826173f74d5044e4f",
  );
});
test("key order does not change the hash; array order does", () => {
  const reordered = {
    version: 1,
    annotations: { openWorldHint: false, idempotentHint: true, destructiveHint: false, readOnlyHint: true },
    inputSchema: { additionalProperties: false, required: ["q"], properties: { q: { maxLength: 10, type: "string" } }, type: "object" },
    description: "FAKE description",
    name: "fake_tool",
  };
  assert.equal(hashToolDefinition(reordered), H);
  const a = { ...DEF, inputSchema: { ...DEF.inputSchema, required: ["a", "b"] } };
  const b = { ...DEF, inputSchema: { ...DEF.inputSchema, required: ["b", "a"] } };
  assert.notEqual(hashToolDefinition(a), hashToolDefinition(b));
});
test("determinism", () => {
  assert.equal(hashToolDefinition(DEF), hashToolDefinition(structuredClone(DEF)));
});
test("hash agrees with the C-014 registry for every approved tool", () => {
  for (const t of loadDefaultToolRegistry().tools) assert.equal(hashToolDefinition(t.definition), t.definitionHash);
});
test("checked-in pin artifact loads and equals one regenerated from the manifest", () => {
  const file = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "approved-tool-hashes.json"), "utf8"));
  const pins = loadPins(file);
  assert.equal(pins.ok, true);
  assert.deepEqual(file, buildPinArtifact(loadDefaultToolRegistry()));
});
