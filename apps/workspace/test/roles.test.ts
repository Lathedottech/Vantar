import { test } from "node:test";
import assert from "node:assert/strict";
import { canOpen, canResolveApprovals, rolesFromGroups, screensFor } from "../src/access/roles.ts";

test("[B-016] no groups, or a non-array claim, sees nothing", () => {
  assert.deepEqual(screensFor([]), []);
  assert.deepEqual(screensFor(undefined), []);
  assert.deepEqual(screensFor("Admin"), []);
  assert.deepEqual(screensFor({ Admin: true }), []);
});

test("[B-016] Viewer sees agents, decisions, approvals and audit, but cannot resolve approvals", () => {
  assert.deepEqual(screensFor(["Viewer"]), ["agents", "decisions", "approvals", "audit"]);
  assert.equal(canResolveApprovals(["Viewer"]), false);
});

test("[B-016] Approver does not see the agents screen", () => {
  assert.equal(canOpen(["Approver"], "agents"), false);
  assert.equal(canOpen(["Approver"], "approvals"), true);
  assert.equal(canResolveApprovals(["Approver"]), true);
});

test("[B-016] group names are case-sensitive and exact", () => {
  assert.deepEqual(screensFor(["admin"]), []);
  assert.deepEqual(screensFor([" Admin"]), []);
  assert.deepEqual(screensFor(["Admin-Team"]), []);
});

test("[B-016] unknown groups are ignored and do not grant screens", () => {
  assert.deepEqual(rolesFromGroups(["Requester", "Admin", "root"]), ["Admin"]);
});

test("[B-016] several groups give the union of their screens", () => {
  assert.deepEqual(screensFor(["Viewer", "Approver"]), ["agents", "decisions", "approvals", "audit"]);
  assert.equal(canResolveApprovals(["Viewer", "Approver"]), true);
});

test("[B-016] a non-string entry in the groups claim does not match a role", () => {
  assert.deepEqual(screensFor([42, null, { name: "Admin" }]), []);
});
