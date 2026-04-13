import { cpSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dopplerRoot = path.resolve(repoRoot, '../doppler');
const targetRoot = path.resolve(repoRoot, 'sites/d4da-com/doppler');

function ensureExists(targetPath) {
  if (!existsSync(targetPath)) {
    throw new Error(`Missing required source path: ${targetPath}`);
  }
}

function resetTarget(targetPath) {
  rmSync(targetPath, { force: true, recursive: true });
}

function ensureParent(targetPath) {
  mkdirSync(path.dirname(targetPath), { recursive: true });
}

function createFilter(sourceRoot, options = {}) {
  const excludeTopLevel = new Set(options.excludeTopLevel ?? []);
  return (sourcePath) => {
    const relativePath = path.relative(sourceRoot, sourcePath);
    if (!relativePath) {
      return true;
    }

    const segments = relativePath.split(path.sep);
    if (segments.some((segment) => segment.startsWith('.'))) {
      return false;
    }
    if (excludeTopLevel.has(segments[0])) {
      return false;
    }
    return true;
  };
}

function syncDirectory(sourceRelative, targetRelative, options = {}) {
  const sourcePath = path.resolve(dopplerRoot, sourceRelative);
  const targetPath = path.resolve(targetRoot, targetRelative);
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  cpSync(sourcePath, targetPath, {
    recursive: true,
    filter: createFilter(sourcePath, options),
  });
  console.log(`synced ${sourceRelative} -> ${path.relative(repoRoot, targetPath)}`);
}

function syncFile(sourceRelative, targetRelative) {
  const sourcePath = path.resolve(dopplerRoot, sourceRelative);
  const targetPath = path.resolve(targetRoot, targetRelative);
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  copyFileSync(sourcePath, targetPath);
  console.log(`synced ${sourceRelative} -> ${path.relative(repoRoot, targetPath)}`);
}

function main() {
  ensureExists(dopplerRoot);
  ensureExists(targetRoot);

  syncDirectory('demo', 'demo', { excludeTopLevel: ['archive'] });
  syncDirectory('src', 'src');
  syncDirectory('benchmarks/vendors', 'benchmarks/vendors');
  syncFile('models/catalog.json', 'models/catalog.json');
  syncFile('LICENSE', 'LICENSE');
  syncFile('NOTICE', 'NOTICE');
}

main();
