// Mirrors columbo/generated/dist-harbor-demo/ into
// d4da/sites/d4da-com/harbor/demo/ so a D4DA `npm run deploy:world`
// publishes the latest Harbor demo bundle.
//
// The Harbor demo build is owned by the Columbo repo. This script runs that
// build and then copies the generated bundle into the D4DA world host.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const columboRoot = path.resolve(repoRoot, '../columbo');
const harborSourceRoot = path.resolve(columboRoot, 'generated/dist-harbor-demo');
const worldRoot = path.resolve(repoRoot, 'sites/d4da-com');
const harborTargetRoot = path.resolve(worldRoot, 'harbor/demo');

function ensureExists(targetPath) {
  if (!existsSync(targetPath)) {
    throw new Error(`Missing required source path: ${targetPath}.`);
  }
}

function resetTarget(targetPath) {
  rmSync(targetPath, { force: true, recursive: true });
}

function ensureParent(targetPath) {
  mkdirSync(path.dirname(targetPath), { recursive: true });
}

function syncDirectory(sourcePath, targetPath) {
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  cpSync(sourcePath, targetPath, { recursive: true });
  console.log(`synced ${path.relative(repoRoot, sourcePath)} -> ${path.relative(repoRoot, targetPath)}`);
}

function buildHarborDemo() {
  ensureExists(columboRoot);
  execFileSync('npm', ['run', 'build:harbor-demo'], {
    cwd: columboRoot,
    stdio: 'inherit',
  });
}

function main() {
  ensureExists(columboRoot);
  buildHarborDemo();
  ensureExists(harborSourceRoot);
  syncDirectory(harborSourceRoot, harborTargetRoot);
}

main();
