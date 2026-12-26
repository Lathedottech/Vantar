import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// B-016 rule: untrusted text is only ever shown as a text node. This test fails if source code reaches for
// a way to insert HTML or run text as code. A real need must come with a review, not slip in unnoticed.

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: "dangerouslySetInnerHTML", pattern: /dangerouslySetInnerHTML/ },
  { name: "innerHTML or outerHTML", pattern: /\.(inner|outer)HTML\b/ },
  { name: "insertAdjacentHTML", pattern: /insertAdjacentHTML/ },
  { name: "document.write", pattern: /document\.write(ln)?\s*\(/ },
  { name: "eval", pattern: /\beval\s*\(/ },
  { name: "new Function", pattern: /new\s+Function\s*\(/ },
  { name: "inline style attribute string", pattern: /setAttribute\(\s*["']style["']/ },
];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

test("[B-016] source code has no raw HTML insertion or code evaluation", () => {
  const all = files(SRC);
  assert.ok(all.length > 0, "found no source files to check");
  for (const file of all) {
    const text = readFileSync(file, "utf8");
    for (const rule of FORBIDDEN) {
      assert.equal(rule.pattern.test(text), false, `${rule.name} found in ${file}`);
    }
  }
});
