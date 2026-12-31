import { test } from "node:test";
import assert from "node:assert/strict";
import { SIGN_IN_HASH, entryView } from "../src/access/entry.ts";

test("[B-025] a signed-out visitor sees the landing page, not the sign-in form", () => {
  assert.equal(entryView("unauthenticated", ""), "landing");
  assert.equal(entryView("unauthenticated", "#something-else"), "landing");
});

test("[B-025] the sign-in form shows only for a signed-out visitor at #sign-in", () => {
  assert.equal(entryView("unauthenticated", SIGN_IN_HASH), "sign-in");
  assert.equal(entryView("unauthenticated", "#SIGN-IN"), "landing");
  assert.equal(entryView("unauthenticated", "#sign-in/extra"), "landing");
});

test("[B-025] a signed-in user always gets the app, whatever the hash", () => {
  assert.equal(entryView("authenticated", ""), "app");
  assert.equal(entryView("authenticated", SIGN_IN_HASH), "app");
});

test("[B-025] the app is never shown unless the status is exactly authenticated", () => {
  for (const status of [undefined, null, "", "AUTHENTICATED", true, 1, {}, "signedIn"]) {
    assert.notEqual(entryView(status, SIGN_IN_HASH), "app");
  }
});

test("[B-025] waiting for the session shows loading, and unknown input shows the landing page", () => {
  assert.equal(entryView("configuring", ""), "loading");
  assert.equal(entryView(undefined, undefined), "landing");
  assert.equal(entryView({}, SIGN_IN_HASH), "landing");
});
