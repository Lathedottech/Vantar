import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadPins } from "../src/index.ts";

const good = () => JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "approved-tool-hashes.json"), "utf8"));

test("valid artifact approves known toolIds only", () => {
  const a = good();
  const pins = loadPins(a);
  assert.equal(pins.ok, true);
  assert.equal(pins.get(a.tools[0].toolId), a.tools[0].definitionHash);
  assert.equal(pins.get("FAKE_unknown@1"), undefined);
  assert.equal(pins.get("__proto__"), undefined);
});
test("malformed artifacts approve nothing", () => {
  const mutants: unknown[] = [
    null, [], "x", {}, { ...good(), schemaVersion: 2 }, { ...good(), extra: 1 }, { ...good(), tools: [] },
    { ...good(), manifestHash: "A".repeat(64) },
    { ...good(), manifestHash: "0".repeat(64) },
    (() => { const a = good(); a.tools[0].definitionHash = "abc"; return a; })(),
    (() => { const a = good(); a.tools[0].toolId = "Bad Id"; return a; })(),
    (() => { const a = good(); a.tools[0].extra = true; return a; })(),
    (() => { const a = good(); a.tools[1].definitionHash = "0".repeat(64); return a; })(),
    (() => { const a = good(); a.tools.push({ ...a.tools[0] }); return a; })(),
    (() => { const a = good(); a.tools.push({ toolId: a.tools[0].toolId.replace("@1", "@2"), definitionHash: "1".repeat(64) }); return a; })(),
  ];
  for (const m of mutants) {
    const pins = loadPins(m);
    assert.equal(pins.ok, false);
    assert.equal(pins.get("ticket_get@1"), undefined);
    assert.ok(pins.errors.length > 0);
  }
});
test("a throwing getter in the artifact fails closed", () => {
  const evil = { get schemaVersion(): number { throw new Error("boom"); } };
  assert.equal(loadPins(evil).ok, false);
});
