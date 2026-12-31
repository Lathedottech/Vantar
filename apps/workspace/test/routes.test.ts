import { test } from "node:test";
import assert from "node:assert/strict";
import { SCREENS } from "../src/access/roles.ts";
import { SCREEN_LABELS, SCREEN_PATHS, navFor, resolveRoute } from "../src/access/routes.ts";

const viewer = { groups: ["Viewer"] };
const approver = { groups: ["Approver"] };
const nobody = { groups: [] };

test("[B-016] signed out always gets login, for known and unknown paths alike", () => {
  assert.deepEqual(resolveRoute("/approvals", null), { kind: "login" });
  assert.deepEqual(resolveRoute("/does-not-exist", null), { kind: "login" });
  assert.deepEqual(resolveRoute("/", undefined), { kind: "login" });
});

test("[B-016] a user may open the screens of their group", () => {
  assert.deepEqual(resolveRoute("/decisions", viewer), { kind: "screen", screen: "decisions" });
  assert.deepEqual(resolveRoute("/approvals", approver), { kind: "screen", screen: "approvals" });
});

test("[B-016] a user is refused a screen outside their group", () => {
  assert.deepEqual(resolveRoute("/agents", approver), { kind: "forbidden" });
  assert.deepEqual(resolveRoute("/audit", nobody), { kind: "forbidden" });
});

test("[B-016] the root redirects to the first screen the user may open", () => {
  assert.deepEqual(resolveRoute("/", viewer), { kind: "redirect", to: "/agents" });
  assert.deepEqual(resolveRoute("/", approver), { kind: "redirect", to: "/decisions" });
});

test("[B-016] a signed-in user in no group gets forbidden at the root, not an empty page", () => {
  assert.deepEqual(resolveRoute("/", nobody), { kind: "forbidden" });
  assert.deepEqual(resolveRoute("/", { groups: undefined }), { kind: "forbidden" });
  assert.deepEqual(resolveRoute("/", { groups: "Admin" }), { kind: "forbidden" });
});

test("[B-016] one trailing slash is accepted", () => {
  assert.deepEqual(resolveRoute("/approvals/", approver), { kind: "screen", screen: "approvals" });
});

test("[B-016] anything that is not an exact known path is not-found", () => {
  const odd = [
    "",
    "/Approvals",
    "/approvals?x=1",
    "/approvals#top",
    "/approvals//",
    "//approvals",
    "/approvals/../audit",
    "/./approvals",
    "/%61pprovals",
    "\\approvals",
    "/approvals/extra",
    "approvals",
    "/approvals ",
    "/approvals\u0000",
  ];
  for (const path of odd) {
    assert.deepEqual(resolveRoute(path, approver), { kind: "not-found" }, JSON.stringify(path));
  }
});

test("[B-016] a path that is not a string is not-found", () => {
  for (const bad of [undefined, null, 42, {}, ["/approvals"]]) {
    assert.deepEqual(resolveRoute(bad, approver), { kind: "not-found" });
  }
});

test("[B-016] navigation lists only permitted screens, in a fixed order", () => {
  assert.deepEqual(
    navFor(["Viewer"]).map((n) => n.screen),
    ["agents", "decisions", "approvals", "audit"],
  );
  assert.deepEqual(
    navFor(["Approver"]).map((n) => n.screen),
    ["decisions", "approvals", "audit"],
  );
  assert.deepEqual(navFor([]), []);
  assert.deepEqual(navFor("Admin"), []);
});

test("[B-016] navigation entries and routes agree, so a link never leads to a refusal", () => {
  for (const groups of [["Admin"], ["Approver"], ["Viewer"], ["Viewer", "Approver"]]) {
    for (const item of navFor(groups)) {
      assert.deepEqual(resolveRoute(item.path, { groups }), { kind: "screen", screen: item.screen });
    }
  }
});

test("[B-016] every screen has a unique absolute path and a label", () => {
  const paths = SCREENS.map((s) => SCREEN_PATHS[s]);
  assert.equal(new Set(paths).size, SCREENS.length);
  for (const s of SCREENS) {
    assert.ok(SCREEN_PATHS[s].startsWith("/"));
    assert.ok(SCREEN_LABELS[s].length > 0);
  }
});
