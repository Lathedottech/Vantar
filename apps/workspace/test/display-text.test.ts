import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MAX_LENGTH, TRUNCATION_SUFFIX, toDisplayText } from "../src/text/display-text.ts";

test("[B-016] markup in untrusted text is returned as literal characters, never altered or interpreted", () => {
  for (const planted of ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "javascript:alert(1)", "{{7*7}} ${7*7}"]) {
    assert.equal(toDisplayText(planted), planted);
  }
});

test("[B-016] ordinary text, tabs and newlines are kept, and CRLF becomes LF", () => {
  assert.equal(toDisplayText("Alex Wilber\tMFA\nphone changed"), "Alex Wilber\tMFA\nphone changed");
  assert.equal(toDisplayText("a\r\nb"), "a\nb");
  assert.equal(toDisplayText("Ünïcödé 日本語 😀"), "Ünïcödé 日本語 😀");
});

test("[B-016] a right-to-left override is made visible instead of reordering the text", () => {
  assert.equal(toDisplayText("ACME\u202E-884"), "ACME⟦U+202E⟧-884");
  assert.equal(toDisplayText("a\u2066b\u2069"), "a⟦U+2066⟧b⟦U+2069⟧");
});

test("[B-016] zero-width and invisible characters are made visible", () => {
  assert.equal(toDisplayText("ACME\u200B-LT"), "ACME⟦U+200B⟧-LT");
  assert.equal(toDisplayText("x\uFEFFy"), "x⟦U+FEFF⟧y");
  assert.equal(toDisplayText("a\u00ADb"), "a⟦U+00AD⟧b");
  assert.equal(toDisplayText("a\u2028b"), "a⟦U+2028⟧b");
});

test("[B-016] control characters and terminal escape sequences are made visible", () => {
  assert.equal(toDisplayText("a\u0000b"), "a⟦U+0000⟧b");
  assert.equal(toDisplayText("\u001B[31mred"), "⟦U+001B⟧[31mred");
  assert.equal(toDisplayText("a\u007Fb\u0085c"), "a⟦U+007F⟧b⟦U+0085⟧c");
});

test("[B-016] invisible Unicode tag characters are made visible", () => {
  assert.equal(toDisplayText("hi\u{E0041}"), "hi⟦U+E0041⟧");
});

test("[B-016] a lone surrogate is made visible, and a valid pair is kept", () => {
  assert.equal(toDisplayText("a\uD800b"), "a⟦U+D800⟧b");
  assert.equal(toDisplayText("😀"), "😀");
});

test("[B-016] values that are not text become an empty string, and objects are never stringified", () => {
  let called = false;
  const trap = {
    toString() {
      called = true;
      return "<script>";
    },
  };
  for (const value of [null, undefined, trap, { a: 1 }, ["x"], () => "x", Symbol("s")]) {
    assert.equal(toDisplayText(value), "");
  }
  assert.equal(called, false);
});

test("[B-016] numbers and booleans are shown as text", () => {
  assert.equal(toDisplayText(42), "42");
  assert.equal(toDisplayText(true), "true");
  assert.equal(toDisplayText(10n), "10");
});

test("[B-016] long text is cut at the limit and says so", () => {
  const out = toDisplayText("a".repeat(5000));
  assert.equal(out, "a".repeat(DEFAULT_MAX_LENGTH) + TRUNCATION_SUFFIX);
  assert.equal(toDisplayText("abcdef", 3), "abc" + TRUNCATION_SUFFIX);
});

test("[B-016] text exactly at the limit is not cut", () => {
  assert.equal(toDisplayText("abc", 3), "abc");
});

test("[B-016] the cut counts code points and never splits a surrogate pair", () => {
  const out = toDisplayText("😀".repeat(10), 3);
  assert.equal(out, "😀😀😀" + TRUNCATION_SUFFIX);
  assert.ok(!out.includes("⟦U+D"));
});

test("[B-016] an invalid limit falls back to the default", () => {
  for (const bad of [0, -1, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
    assert.equal(toDisplayText("a".repeat(DEFAULT_MAX_LENGTH + 1), bad), "a".repeat(DEFAULT_MAX_LENGTH) + TRUNCATION_SUFFIX);
  }
});

test("[B-016] applying it twice gives the same result as once", () => {
  const sample = "ACME\u202E-884\u200B <b>x</b>\u001B[0m\r\nend";
  const once = toDisplayText(sample);
  assert.equal(toDisplayText(once), once);
});
