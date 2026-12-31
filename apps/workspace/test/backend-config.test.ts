import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPECTED_REGION, readCognitoConfig } from "../src/config/backend-config.ts";

const good = {
  auth: { user_pool_id: `${EXPECTED_REGION}_AbCdEf123`, user_pool_client_id: "abcdefghij1234567890", aws_region: EXPECTED_REGION },
};

test("[B-016] a complete outputs file gives the pool and client, and nothing else", () => {
  assert.deepEqual(readCognitoConfig(good), {
    userPoolId: `${EXPECTED_REGION}_AbCdEf123`,
    userPoolClientId: "abcdefghij1234567890",
  });
});

test("[B-016] the identity pool in the outputs is ignored, so the browser asks for no AWS credentials", () => {
  const withIdentity = { auth: { ...good.auth, identity_pool_id: `${EXPECTED_REGION}:00000000-0000-0000-0000-000000000000` } };
  const cfg = readCognitoConfig(withIdentity);
  assert.ok(cfg !== null);
  assert.deepEqual(Object.keys(cfg).sort(), ["userPoolClientId", "userPoolId"]);
});

test("[B-016] a missing or empty outputs file gives null", () => {
  for (const bad of [undefined, null, {}, [], "text", 42, { auth: null }, { auth: [] }, { auth: {} }]) {
    assert.equal(readCognitoConfig(bad), null);
  }
});

test("[B-016] a missing or mistyped field gives null", () => {
  assert.equal(readCognitoConfig({ auth: { user_pool_client_id: "abcdefghij1234567890" } }), null);
  assert.equal(readCognitoConfig({ auth: { user_pool_id: `${EXPECTED_REGION}_AbCdEf123` } }), null);
  assert.equal(readCognitoConfig({ auth: { ...good.auth, user_pool_id: 123 } }), null);
  assert.equal(readCognitoConfig({ auth: { ...good.auth, user_pool_client_id: ["x"] } }), null);
});

test("[B-016] a pool in another region is refused, because the Content-Security-Policy would block it", () => {
  assert.equal(readCognitoConfig({ auth: { ...good.auth, user_pool_id: "us-east-1_AbCdEf123" } }), null);
});

test("[B-016] malformed ids are refused", () => {
  const ids = [`${EXPECTED_REGION}_`, `${EXPECTED_REGION}_ab`, `${EXPECTED_REGION}_AbCdEf123 `, `${EXPECTED_REGION}_AbCd/../x`, "AbCdEf123"];
  for (const id of ids) assert.equal(readCognitoConfig({ auth: { ...good.auth, user_pool_id: id } }), null, id);
  for (const id of ["short", "abcdefghij 1234", "abcdefghij1234567890\n", "a".repeat(65)]) {
    assert.equal(readCognitoConfig({ auth: { ...good.auth, user_pool_client_id: id } }), null, id);
  }
});
