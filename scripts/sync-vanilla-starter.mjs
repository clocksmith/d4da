#!/usr/bin/env node
// Copies the vanilla-web-starter DOM runtime into src/vendor/vanilla-web-starter/dom and pins it.
// The starter is plain JavaScript: modules are packages/dom/src/*.mjs and their optional
// declarations are types/dom/*.d.mts. Both are copied side by side so TypeScript reads each
// module's types from an ordinary relative import.
//
//   node scripts/sync-vanilla-starter.mjs --write   copy the sibling checkout's committed files
//   node scripts/sync-vanilla-starter.mjs --check   verify the copy against UPSTREAM.json
//
// Never edit the copied files here. Change the starter, then run --write.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const upstreamRoot = resolve(root, '..', 'vanilla-web-starter');
const localDir = join(root, 'src', 'vendor', 'vanilla-web-starter', 'dom');
const manifestPath = join(localDir, 'UPSTREAM.json');
const sources = [
  { dir: 'packages/dom/src', suffix: '.mjs' },
  { dir: 'types/dom', suffix: '.d.mts' },
];
const digest = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const git = (...args) => execFileSync('git', ['-C', upstreamRoot, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });

function readCommitted(commit) {
  const files = new Map();
  for (const { dir, suffix } of sources) {
    for (const entry of git('ls-tree', '-z', `${commit}:${dir}`).toString().split('\0').filter(Boolean)) {
      const name = entry.slice(entry.indexOf('\t') + 1);
      if (name.endsWith(suffix)) files.set(name, git('show', `${commit}:${dir}/${name}`));
    }
  }
  const modules = [...files.keys()].filter((name) => name.endsWith('.mjs'));
  const undeclared = modules.filter((name) => !files.has(name.replace(/\.mjs$/, '.d.mts')));
  if (modules.length === 0 || undeclared.length > 0) {
    throw new Error(`Starter commit ${commit} has ${modules.length} modules and no declaration for [${undeclared.join(', ')}]; nothing was copied.`);
  }
  return files;
}

function localFiles() {
  if (!existsSync(localDir)) return {};
  return Object.fromEntries(readdirSync(localDir).filter((name) => name !== 'UPSTREAM.json').sort()
    .map((name) => [name, digest(readFileSync(join(localDir, name)))]));
}

if (process.argv.includes('--write')) {
  const commit = git('rev-parse', 'HEAD').toString().trim();
  const files = readCommitted(commit);
  mkdirSync(localDir, { recursive: true });
  for (const name of Object.keys(localFiles())) if (!files.has(name)) rmSync(join(localDir, name));
  for (const [name, bytes] of files) writeFileSync(join(localDir, name), bytes);
  const manifest = {
    upstream: 'vanilla-web-starter',
    sources: sources.map(({ dir, suffix }) => `${dir}/*${suffix}`),
    commit,
    files: Object.fromEntries([...files].sort().map(([name, bytes]) => [name, digest(bytes)])),
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[sync-vanilla-starter] copied ${files.size} files at ${commit.slice(0, 9)}.`);
} else {
  if (!existsSync(manifestPath)) throw new Error(`Missing ${manifestPath}. Run: node scripts/sync-vanilla-starter.mjs --write`);
  const expected = JSON.parse(readFileSync(manifestPath, 'utf8')).files ?? {};
  const actual = localFiles();
  const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
  const wrong = names.filter((name) => expected[name] !== actual[name]);
  if (names.length === 0 || wrong.length > 0) {
    console.error(`[sync-vanilla-starter] the copy does not match UPSTREAM.json: ${wrong.join(', ') || 'no files'}. Run --write; never edit the copy.`);
    process.exit(1);
  }
  console.log(`[sync-vanilla-starter] ${names.length} files match UPSTREAM.json.`);
}
