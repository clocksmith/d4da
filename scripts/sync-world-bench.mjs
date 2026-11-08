// Publishes Bench Explorer into d4da/sites/d4da-com/bench/.
//
// Bench Explorer lives in the private hatch repo at hatch/bench-explorer. Its
// public/ directory is built from sibling Doppler, Doe and Reploid checkouts by
// `npm run check` there (data build, contract check and tests). Run that first.
// This copy refuses machine names, tailnet addresses and home paths that the
// explorer's own redaction missed.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostedSync } from './hosted-sync.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

let benchSourceRoot = path.resolve(
  process.env.BENCH_WORLD_SOURCE || path.resolve(repoRoot, '../hatch/bench-explorer'),
);
const sync = hostedSync(repoRoot, 'bench', { bench: benchSourceRoot });
benchSourceRoot = sync.sourceRoots.bench;

const PRIVATE_IDENTIFIER = /\b(jupiter|mars)\b|tailscale|\.ts\.net\b|\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b|\/Users\/|\/home\/|\/run\/media\//i;
const TEXT_FILE = /\.(html|js|json|css|svg|txt|md)$/i;

function privateIdentifierFindings(root, relative = '') {
  const findings = [];
  for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) findings.push(...privateIdentifierFindings(root, child));
    else if (TEXT_FILE.test(entry.name)) {
      const match = readFileSync(path.join(root, child), 'utf8').match(PRIVATE_IDENTIFIER);
      if (match) findings.push(`${child}: ${match[0]}`);
    }
  }
  return findings;
}

function main() {
  const source = path.resolve(benchSourceRoot, 'public');
  for (const required of ['index.html', 'app/main.js', 'data/index.json']) {
    if (!existsSync(path.resolve(source, required))) {
      throw new Error(`Bench Explorer is not built (missing public/${required}); run npm run check in hatch/bench-explorer.`);
    }
  }
  sync.copy(source, sync.staging);
  const findings = privateIdentifierFindings(sync.staging);
  if (findings.length) {
    throw new Error(`Bench Explorer output contains private identifiers:\n${findings.slice(0, 10).join('\n')}`);
  }
}

try { main(); sync.finish(); }
catch (error) { sync.fail(error); throw error; }
