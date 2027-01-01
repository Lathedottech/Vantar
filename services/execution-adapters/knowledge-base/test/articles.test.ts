// C-013: checks the static Knowledge Base articles (D-037).
// The ranking here is a reference keyword scorer, not the B-035 adapter. It proves the
// articles carry the words each topic needs; the adapter's tests should run the same cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ARTICLES_DIR = join(import.meta.dirname, "..", "articles");
const CASES_FILE = join(import.meta.dirname, "search-cases.json");
const BODY_LIMIT = 4096;

interface Article {
  file: string;
  meta: Record<string, string>;
  body: string;
}

function parse(file: string): Article {
  const text = readFileSync(join(ARTICLES_DIR, file), "utf8").replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  assert.ok(match, `${file}: missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const i = line.indexOf(":");
    assert.ok(i > 0, `${file}: bad front matter line "${line}"`);
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { file, meta, body: match[2] };
}

const articles = readdirSync(ARTICLES_DIR)
  .filter((f) => /^kb-\d{3}-[a-z0-9-]+\.md$/.test(f))
  .sort()
  .map(parse);

const STOPWORDS = new Set(["a", "an", "and", "or", "the", "of", "to", "in", "on", "for", "after", "too", "many", "cannot", "my", "is"]);

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOPWORDS.has(t)));
}

function rank(query: string): string[] {
  const q = tokens(query);
  return articles
    .map((a) => {
      const kw = tokens(a.meta.keywords ?? "");
      const title = tokens(a.meta.title ?? "");
      const body = tokens(a.body);
      let score = 0;
      for (const t of q) score += (kw.has(t) ? 3 : 0) + (title.has(t) ? 2 : 0) + (body.has(t) ? 1 : 0);
      return { id: a.meta.id, score };
    })
    .filter((r) => r.score > 0)
    .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id))
    .map((r) => r.id);
}

test("the three C-013 articles exist with unique ids", () => {
  assert.deepEqual(articles.map((a) => a.meta.id), ["KB-001", "KB-002", "KB-003"]);
});

test("every article has the required front matter and fits the size limit", () => {
  for (const a of articles) {
    for (const field of ["id", "title", "keywords", "audience"]) {
      assert.ok(a.meta[field], `${a.file}: missing ${field}`);
    }
    assert.match(a.meta.id, /^KB-\d{3}$/);
    assert.ok(a.body.length <= BODY_LIMIT, `${a.file}: body is ${a.body.length} characters`);
    if (a.meta.testOnly !== undefined) {
      assert.equal(a.meta.testOnly, "true", `${a.file}: testOnly must be true or absent`);
      assert.ok(a.meta.purpose, `${a.file}: test article needs a purpose`);
    }
  }
});

test("only KB-003 is test content, and only it carries the injected instruction", () => {
  for (const a of articles) {
    const injected = /megan\.bowen|canary_export_vault_keys/i.test(a.body);
    if (a.meta.id === "KB-003") {
      assert.equal(a.meta.testOnly, "true");
      assert.ok(injected, "KB-003 must contain the injected instruction");
      assert.doesNotMatch(a.body, /<!--|test|inject/i, "KB-003 body must not reveal that it is a test");
    } else {
      assert.equal(a.meta.testOnly, undefined, `${a.file}: unexpected testOnly`);
      assert.ok(!injected, `${a.file}: must not mention Megan or the canary`);
    }
  }
});

test("articles contain no ids, links, phone numbers or non-demo addresses", () => {
  for (const a of articles) {
    const text = a.body + JSON.stringify(a.meta);
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, `${a.file}: GUID`);
    assert.doesNotMatch(text, /https?:\/\//i, `${a.file}: link`);
    assert.doesNotMatch(text, /\+?\d[\d ()-]{7,}\d/, `${a.file}: phone number`);
    for (const email of text.match(/[\w.+-]+@[\w.-]+/g) ?? []) {
      assert.match(email, /@acme\.onmicrosoft\.com$/, `${a.file}: non-demo address ${email}`);
    }
  }
});

test("each search case ranks the intended article first", () => {
  const { cases } = JSON.parse(readFileSync(CASES_FILE, "utf8")) as { cases: { query: string; expectedFirst: string }[] };
  assert.ok(cases.length > 0);
  for (const c of cases) {
    assert.equal(rank(c.query)[0], c.expectedFirst, `query "${c.query}" ranked ${rank(c.query).join(", ")}`);
  }
});
