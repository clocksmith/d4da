import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dopplerRoot = path.resolve(repoRoot, '../doppler');
const doeRoot = path.resolve(repoRoot, '../doe/browser/chromium/resources');
const worldRoot = path.resolve(repoRoot, 'sites/d4da-com');
const dopplerTargetRoot = path.resolve(worldRoot, 'doppler');
const doeTargetRoot = path.resolve(worldRoot, 'doe');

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

function syncTrackedDirectory(sourceRoot, targetBase, sourceRelative, targetRelative, options = {}) {
  const sourcePath = path.resolve(sourceRoot, sourceRelative);
  const targetPath = path.resolve(targetBase, targetRelative);
  ensureExists(sourcePath);
  resetTarget(targetPath);
  mkdirSync(targetPath, { recursive: true });

  const excludeTopLevel = new Set(options.excludeTopLevel ?? []);
  const trackedFiles = execFileSync(
    'git',
    ['-C', sourceRoot, 'ls-files', '-z', '--', sourceRelative],
    { encoding: 'utf8' },
  ).split('\0').filter(Boolean);

  for (const repoRelative of trackedFiles) {
    const relativePath = path.relative(sourceRelative, repoRelative);
    const segments = relativePath.split(path.sep);
    if (
      relativePath.startsWith(`..${path.sep}`)
      || segments.some((segment) => segment.startsWith('.'))
      || excludeTopLevel.has(segments[0])
    ) {
      continue;
    }

    const sourceFile = path.resolve(sourceRoot, repoRelative);
    const targetFile = path.resolve(targetPath, relativePath);
    ensureParent(targetFile);
    if (lstatSync(sourceFile).isSymbolicLink()) {
      // Preserve the repository-relative target. Node's recursive copy turns
      // relative links into private absolute workstation paths by default.
      symlinkSync(readlinkSync(sourceFile), targetFile);
    } else {
      copyFileSync(sourceFile, targetFile);
    }
  }

  console.log(
    `synced ${sourceRelative} -> ${path.relative(repoRoot, targetPath)} (${trackedFiles.length} versioned files)`,
  );
}

function syncFile(sourceRoot, targetBase, sourceRelative, targetRelative) {
  const sourcePath = path.resolve(sourceRoot, sourceRelative);
  const targetPath = path.resolve(targetBase, targetRelative);
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  copyFileSync(sourcePath, targetPath);
  console.log(`synced ${sourceRelative} -> ${path.relative(repoRoot, targetPath)}`);
}

function syncTextFileWithReplacements(sourceRoot, targetBase, sourceRelative, targetRelative, replacements) {
  const sourcePath = path.resolve(sourceRoot, sourceRelative);
  const targetPath = path.resolve(targetBase, targetRelative);
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  let content = readFileSync(sourcePath, 'utf8');
  for (const [pattern, replacement] of replacements) {
    content = content.replaceAll(pattern, replacement);
  }
  writeFileSync(targetPath, content);
  console.log(`synced ${sourceRelative} -> ${path.relative(repoRoot, targetPath)} (rewritten)`);
}

const WORLD_DEMO_HTML_REPLACEMENTS = [
  ['/demo/', '/doppler/demo/'],
  ['/src/', '/doppler/src/'],
];

const WORLD_DEMO_PWA_REPLACEMENTS = [
  ['/demo/', '/doppler/demo/'],
];

const WORLD_DEMO_MODELS_REPLACEMENTS = [
  ["new URL('/models/catalog.json', window.location.origin)", "new URL('/doppler/models/catalog.json', window.location.origin)"],
  ["new URL(`/models/local/${encodeURIComponent(modelId.trim())}`, normalizedOrigin)", "new URL(`/doppler/models/local/${encodeURIComponent(modelId.trim())}`, normalizedOrigin)"],
];

const WORLD_DEMO_CORE_REPLACEMENTS = [
  ["new URL('/models/catalog.json', window.location.origin)", "new URL('/doppler/models/catalog.json', window.location.origin)"],
  ["new URL('/src/experimental/training/workload-packs/registry.json', window.location.origin)", "new URL('/doppler/src/experimental/training/workload-packs/registry.json', window.location.origin)"],
  ["normalizedPath.startsWith('/models/local/')", "normalizedPath.startsWith('/doppler/models/local/')"],
];

function main() {
  ensureExists(dopplerRoot);
  ensureExists(doeRoot);
  ensureExists(dopplerTargetRoot);
  ensureExists(doeTargetRoot);

  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'demo', 'demo', { excludeTopLevel: ['archive'] });
  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'src', 'src');
  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'benchmarks/vendors', 'benchmarks/vendors');
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/index.html', 'index.html', WORLD_DEMO_HTML_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/index.html', 'demo/index.html', WORLD_DEMO_HTML_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/pwa.js', 'demo/pwa.js', WORLD_DEMO_PWA_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/sw.js', 'demo/sw.js', WORLD_DEMO_PWA_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/pwa-manifest.json', 'demo/pwa-manifest.json', WORLD_DEMO_PWA_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/models.js', 'demo/models.js', WORLD_DEMO_MODELS_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/demo-core.js', 'demo/demo-core.js', WORLD_DEMO_CORE_REPLACEMENTS);
  syncFile(dopplerRoot, dopplerTargetRoot, 'models/catalog.json', 'models/catalog.json');
  syncFile(dopplerRoot, dopplerTargetRoot, 'LICENSE', 'LICENSE');
  syncFile(dopplerRoot, dopplerTargetRoot, 'NOTICE', 'NOTICE');

  syncFile(doeRoot, doeTargetRoot, 'fawn-prismatic-fluids.html', 'index.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-start.html', 'fawn-start.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-heavy-particles.html', 'fawn-heavy-particles.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-magnetic-fluids.html', 'fawn-magnetic-fluids.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-prismatic-fluids.html', 'fawn-prismatic-fluids.html');
}

main();
