// Forbidden-path checks (B-001, SEC-11 static part, SEC-13 static part).
// Fails when code outside the approved locations reaches Microsoft hosts or
// SDKs, imports agent instruction files, or reads environment variables outside
// a config module. Dependency-free so it runs before any workspace exists.
// Rule list: approval by Team A is pending (B-001 acceptance criterion).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = [
  {
    id: 'FP-01',
    description: 'Microsoft Graph or Entra endpoint outside execution adapters',
    pattern: /graph\.microsoft\.com|login\.microsoftonline\.com|graph\.windows\.net/i,
    scope: null,
    allowIn: ['services/execution-adapters/'],
  },
  {
    id: 'FP-02',
    description: 'Microsoft Graph SDK or identity library outside execution adapters',
    pattern: /@microsoft\/microsoft-graph-client|@microsoft\/msal-node|@azure\/msal-node|@azure\/identity/,
    scope: null,
    allowIn: ['services/execution-adapters/'],
  },
  {
    id: 'FP-03',
    description: 'Service or package imports an agent instruction file (INV-08)',
    pattern: /(?:from\s+|import\s*\(|require\s*\()\s*['"][^'"]*\bagent\//,
    scope: ['services/', 'packages/'],
    allowIn: [],
  },
  {
    id: 'FP-04',
    description: 'process.env read outside a config module',
    pattern: /\bprocess\.env\b/,
    scope: ['services/', 'packages/', 'apps/'],
    allowIn: [],
    allowFile: /(^|\/)config(\.[cm]?[jt]sx?$|\/)/,
  },
];

// Directories and file types that carry code or configuration. Documentation is
// excluded on purpose: the design docs name Microsoft hosts by design.
const SCAN_ROOTS = ['services', 'packages', 'apps', 'infrastructure', 'tests', 'agent', '.github'];
const SCAN_FILES = ['package.json'];
const TEXT_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|ya?ml|sh|ps1|tf)$/i;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'coverage']);

function listFiles(dir, out) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) listFiles(full, out);
    else if (TEXT_EXT.test(name)) out.push(full);
  }
  return out;
}

function toPosix(p) {
  return p.split(sep).join('/');
}

export function findViolations(root) {
  const files = [];
  for (const dir of SCAN_ROOTS) {
    const full = join(root, dir);
    try {
      if (statSync(full).isDirectory()) listFiles(full, files);
    } catch {
      // Root does not exist yet in this checkout. Nothing to scan there.
    }
  }
  for (const f of SCAN_FILES) {
    try {
      statSync(join(root, f));
      files.push(join(root, f));
    } catch {
      // Optional file.
    }
  }

  const violations = [];
  for (const file of files) {
    const rel = toPosix(relative(root, file));
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (const rule of RULES) {
      if (rule.scope && !rule.scope.some((s) => rel.startsWith(s))) continue;
      if (rule.allowIn.some((s) => rel.startsWith(s))) continue;
      if (rule.allowFile && rule.allowFile.test(rel)) continue;
      lines.forEach((line, i) => {
        if (rule.pattern.test(line)) {
          violations.push({ rule: rule.id, file: rel, line: i + 1, text: line.trim() });
        }
      });
    }
  }
  return violations;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = process.argv[2] ?? process.cwd();
  const violations = findViolations(root);
  if (violations.length === 0) {
    console.log('forbidden-paths: no violations');
  } else {
    for (const v of violations) {
      console.error(`${v.rule} ${v.file}:${v.line}: ${v.text}`);
    }
    console.error(`forbidden-paths: ${violations.length} violation(s)`);
    process.exit(1);
  }
}
