import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { findViolations } from './forbidden-paths.mjs';

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'fp-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function run(files) {
  const root = tree(files);
  try {
    return findViolations(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('[B-001] clean tree has no violations', () => {
  assert.deepEqual(run({ 'services/runtime-gateway/index.ts': 'export const x = 1;\n' }), []);
});

test('[SEC-11] Graph host in a gateway service is refused', () => {
  const v = run({
    'services/runtime-gateway/graph.ts': "const url = 'https://graph.microsoft.com/v1.0/users';\n",
  });
  assert.equal(v.length, 1);
  assert.equal(v[0].rule, 'FP-01');
});

test('[SEC-11] Graph host inside execution adapters is allowed', () => {
  const v = run({
    'services/execution-adapters/entra-graph/client.ts': "const u = 'https://graph.microsoft.com';\n",
  });
  assert.deepEqual(v, []);
});

test('[SEC-11] Microsoft identity SDK outside adapters is refused', () => {
  const v = run({
    'packages/agent-identity/package.json': '{ "dependencies": { "@azure/identity": "1.0.0" } }\n',
  });
  assert.equal(v[0].rule, 'FP-02');
});

test('[SEC-13] service importing an agent instruction file is refused', () => {
  const v = run({
    'services/policy-engine/load.ts': "import rules from '../../agent/sd-support/SKILL.md';\n",
  });
  assert.equal(v[0].rule, 'FP-03');
});

test('[B-001] process.env in a service handler is refused', () => {
  const v = run({ 'services/runtime-gateway/handler.ts': 'const s = process.env.SECRET;\n' });
  assert.equal(v[0].rule, 'FP-04');
});

test('[B-001] process.env inside a config module is allowed', () => {
  assert.deepEqual(run({ 'services/runtime-gateway/config.ts': 'export const e = process.env.VANTAR_ENV;\n' }), []);
  assert.deepEqual(run({ 'packages/contracts/config/index.ts': 'export const e = process.env.VANTAR_ENV;\n' }), []);
});

test('[B-001] documentation is not scanned', () => {
  assert.deepEqual(run({ 'docs/01-architecture/system.md': 'graph.microsoft.com process.env\n' }), []);
});
