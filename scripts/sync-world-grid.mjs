// Publishes the Grid static surface into d4da/sites/d4da-com/grid/.
//
// The currently available Grid browser artifact lives in the 256one repo at
// public/labs/grid/. D4DA copies that artifact into the world host and vendors
// the sibling Plasma browser/runtime subset under /grid/vendor/plasma so
// /grid/ is standalone.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostedSync } from './hosted-sync.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const worldRoot = path.resolve(repoRoot, 'sites/d4da-com');

let gridSourceRoot = path.resolve(
  process.env.GRID_WORLD_SOURCE || path.resolve(repoRoot, '../256one/public/labs/grid'),
);
let plasmaSourceRoot = path.resolve(
  process.env.GRID_PLASMA_SOURCE || path.resolve(repoRoot, '../plasma'),
);
const sync = hostedSync(repoRoot, 'grid', { grid: gridSourceRoot, plasma: plasmaSourceRoot });
gridSourceRoot = sync.sourceRoots.grid; plasmaSourceRoot = sync.sourceRoots.plasma;
const gridTargetRoot = sync.staging;
const plasmaTargetRoot = path.resolve(gridTargetRoot, 'vendor/plasma');

const GRID_PLASMA_RUNTIME_DEFAULT = "return globalThis.__GRID_PLASMA_MODULE_URL || '/vendor/plasma/src/index.js';";
const D4DA_GRID_PLASMA_RUNTIME_DEFAULT = "return globalThis.__GRID_PLASMA_MODULE_URL || '/grid/vendor/plasma/src/index.js';";

const PLASMA_RUNTIME_DIRS = Object.freeze([
  'src',
  'contracts',
  'profiles',
]);

const PLASMA_RUNTIME_FILES = Object.freeze([
  'package.json',
]);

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
  sync.copy(sourcePath, targetPath);
  console.log(`synced ${path.relative(repoRoot, sourcePath)} -> ${path.relative(repoRoot, targetPath)}`);
}

function syncFile(sourcePath, targetPath) {
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  sync.copy(sourcePath, targetPath);
  console.log(`synced ${path.relative(repoRoot, sourcePath)} -> ${path.relative(repoRoot, targetPath)}`);
}

function syncPlasmaRuntime() {
  ensureExists(plasmaSourceRoot);
  resetTarget(plasmaTargetRoot);
  mkdirSync(plasmaTargetRoot, { recursive: true });

  for (const dir of PLASMA_RUNTIME_DIRS) {
    syncDirectory(path.resolve(plasmaSourceRoot, dir), path.resolve(plasmaTargetRoot, dir));
  }

  for (const file of PLASMA_RUNTIME_FILES) {
    syncFile(path.resolve(plasmaSourceRoot, file), path.resolve(plasmaTargetRoot, file));
  }
}

function rewriteRequiredText(targetPath, from, to) {
  ensureExists(targetPath);
  const before = readFileSync(targetPath, 'utf8');
  if (!before.includes(from)) {
    throw new Error(`Expected text not found in ${path.relative(repoRoot, targetPath)}.`);
  }
  writeFileSync(targetPath, before.replaceAll(from, to));
  console.log(`rewrote ${path.relative(repoRoot, targetPath)}`);
}

function main() {
  syncDirectory(gridSourceRoot, gridTargetRoot);
  syncPlasmaRuntime();
  rewriteRequiredText(
    path.resolve(gridTargetRoot, 'plasma/runtime.js'),
    GRID_PLASMA_RUNTIME_DEFAULT,
    D4DA_GRID_PLASMA_RUNTIME_DEFAULT,
  );
}

try { main(); sync.finish(); }
catch (error) { sync.fail(error); throw error; }
