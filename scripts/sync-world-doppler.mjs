import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  mkdtempSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dopplerRoot = path.resolve(process.env.DOPPLER_WORLD_SOURCE || path.resolve(repoRoot, '../doppler'));
const worldRoot = path.resolve(repoRoot, 'sites/d4da-com');
const dopplerTargetRoot = path.resolve(worldRoot, 'doppler');
export const DOPPLER_PIN_PATH = path.resolve(repoRoot, 'scripts/hosting-pins/doppler.json');

export function readDopplerPin(root = repoRoot) {
  const pinPath = path.resolve(root, 'scripts/hosting-pins/doppler.json');
  if (!existsSync(pinPath)) {
    throw new Error(`Missing Doppler hosting pin: ${path.relative(root, pinPath)}`);
  }
  const pin = JSON.parse(readFileSync(pinPath, 'utf8'));
  if (pin?.schema !== 'd4da.hosted-doppler-pin/v1'
    || !/^[0-9a-f]{40}$/.test(pin.demoSourceCommit ?? '')
    || !/^[0-9a-f]{40}$/.test(pin.runtime?.sourceCommit ?? '')
    || !/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/.test(pin.runtime?.version ?? '')
    || !/^[0-9a-f]{64}$/.test(pin.runtime?.inventorySha256 ?? '')) {
    throw new Error(`Invalid Doppler hosting pin: ${path.relative(root, pinPath)}`);
  }
  return pin;
}

export function assertPinnedDopplerSource({
  sourceCommit,
  sourceVersion,
  sourceInventorySha256,
  retainedRuntime = null,
  demoOnly = false,
  pin,
}) {
  if (demoOnly) {
    if (sourceCommit !== pin.demoSourceCommit) {
      throw new Error(
        `Refusing --demo-only sync from unpinned Doppler source commit ${sourceCommit} `
        + `(pinned demoSourceCommit is ${pin.demoSourceCommit}, runtime.sourceCommit is ${pin.runtime.sourceCommit}; `
        + 'pass --update-pin only for a qualified release).',
      );
    }
    if (retainedRuntime) {
      if (retainedRuntime.sourceCommit !== pin.runtime.sourceCommit
        || retainedRuntime.version !== pin.runtime.version
        || retainedRuntime.inventorySha256 !== pin.runtime.inventorySha256) {
        throw new Error(
          `Refusing --demo-only sync because retained runtime (${retainedRuntime.sourceCommit}, ${retainedRuntime.version}, ${retainedRuntime.inventorySha256}) `
          + `does not match pinned runtime (${pin.runtime.sourceCommit}, ${pin.runtime.version}, ${pin.runtime.inventorySha256}; `
          + `pinned demoSourceCommit is ${pin.demoSourceCommit}).`,
        );
      }
    }
    return;
  }
  if (pin.demoSourceCommit !== pin.runtime.sourceCommit) {
    throw new Error(
      `Refusing full sync while pinned demoSourceCommit (${pin.demoSourceCommit}) differs from pinned runtime.sourceCommit (${pin.runtime.sourceCommit}); `
      + 'use --demo-only to refresh demo at its pin or pass --update-pin to realign both pins.',
    );
  }
  if (sourceCommit !== pin.runtime.sourceCommit || sourceCommit !== pin.demoSourceCommit) {
    throw new Error(
      `Refusing to sync unpinned Doppler source commit ${sourceCommit} `
      + `(pinned demoSourceCommit is ${pin.demoSourceCommit}, pinned runtime.sourceCommit is ${pin.runtime.sourceCommit}; `
      + 'pass --update-pin only for a qualified release).',
    );
  }
  if (sourceVersion !== pin.runtime.version) {
    throw new Error(
      `Refusing to sync Doppler version ${sourceVersion} `
      + `(pinned vetted version is ${pin.runtime.version}).`,
    );
  }
  if (sourceInventorySha256 && sourceInventorySha256 !== pin.runtime.inventorySha256) {
    throw new Error(
      `Refusing to sync Doppler bytes with inventorySha256 ${sourceInventorySha256} `
      + `(pinned vetted inventorySha256 is ${pin.runtime.inventorySha256}).`,
    );
  }
}

// src/tooling/browser-harness imports the browser kernel suite from tests/kernels,
// and the suite loads these fixtures, so the published runtime carries them at
// the same commit. The demo shell manifest step fails if the suite needs more.
const KERNEL_SUITE_FIXTURES = [
  'linear-core-activation-accuracy.json',
  'linear-core-refined-accuracy.json',
  'q4k-ordered-accumulation.json',
  'rmsnorm-inverse-root.json',
].map((name) => `tests/fixtures/${name}`);
const RUNTIME_PATHS = ['src', 'tests/kernels', ...KERNEL_SUITE_FIXTURES, 'benchmarks/vendors', 'models/catalog.json', 'LICENSE', 'NOTICE'];
const OMITTED_VENDOR_DIRECTORIES = ['fixtures/qwen-3-5-2b-reference'];

export function runtimeIdentity(root) {
  const files = [];
  function visit(relative) {
    const absolute = path.resolve(root, relative);
    const stat = lstatSync(absolute);
    if (stat.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) visit(`${relative}/${name}`);
    } else if (stat.isSymbolicLink()) {
      files.push([relative, 'symlink', readlinkSync(absolute)]);
    } else if (stat.isFile()) {
      files.push([relative, 'file', createHash('sha256').update(readFileSync(absolute)).digest('hex')]);
    } else {
      throw new Error(`Unsupported runtime file: ${relative}`);
    }
  }
  for (const relative of RUNTIME_PATHS) visit(relative);
  const version = readFileSync(path.resolve(root, 'src/version.js'), 'utf8')
    .match(/export const DOPPLER_VERSION = '([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)';/)?.[1];
  if (!version) throw new Error('Hosted Doppler runtime has no valid version.');
  return {
    version,
    inventorySha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
  };
}

export function frozenRuntimeIdentity(sourceRoot, sourceCommit) {
  if (!/^[0-9a-f]{40}$/.test(sourceCommit ?? '')) throw new Error('Runtime provenance requires a full frozen source commit.');
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'doppler-frozen-runtime-'));
  try {
    const archive = execFileSync('git', ['archive', sourceCommit, '--', ...RUNTIME_PATHS], {
      cwd: sourceRoot, maxBuffer: 64 * 1024 * 1024,
    });
    execFileSync('tar', ['-x', '-C', temporary], { input: archive });
    function removeHidden(directory) {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const absolute = path.join(directory, entry.name);
        if (entry.name.startsWith('.')) rmSync(absolute, { recursive: true, force: true });
        else if (entry.isDirectory()) removeHidden(absolute);
      }
    }
    removeHidden(temporary);
    for (const directory of OMITTED_VENDOR_DIRECTORIES) {
      rmSync(path.join(temporary, 'benchmarks/vendors', directory), { recursive: true, force: true });
    }
    execFileSync(process.execPath, [
      path.resolve(repoRoot, 'scripts/check-publication-hygiene.mjs'), temporary, '--write',
    ], { cwd: repoRoot });
    return runtimeIdentity(temporary);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function committedRuntimeIdentity(commit) {
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'd4da-runtime-provenance-'));
  try {
    const archive = execFileSync('git', ['archive', commit, '--', ...RUNTIME_PATHS.map(
      (relative) => `sites/d4da-com/doppler/${relative}`
    )], { cwd: repoRoot, maxBuffer: 64 * 1024 * 1024 });
    execFileSync('tar', ['-x', '-C', temporary], { input: archive });
    return runtimeIdentity(path.join(temporary, 'sites/d4da-com/doppler'));
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function retainedRuntimeReceipt() {
  const actual = runtimeIdentity(dopplerTargetRoot);
  const previous = JSON.parse(readFileSync(path.join(dopplerTargetRoot, 'release.json'), 'utf8'));
  if (previous.runtime) {
    if (previous.runtime.version !== actual.version || previous.runtime.inventorySha256 !== actual.inventorySha256) {
      throw new Error('Retained Doppler runtime differs from its bound publication receipt.');
    }
    const frozen = frozenRuntimeIdentity(dopplerRoot, previous.runtime.sourceCommit);
    if (JSON.stringify(frozen) !== JSON.stringify(actual)) throw new Error('Retained runtime differs from its frozen source publication.');
    return previous.runtime;
  }
  // Legacy receipts combined demo and runtime source. Recover the runtime only
  // from the committed publisher baseline, never by blessing current bytes.
  // A publication merge preserves the incoming committed runtime generation.
  let hostingRef = 'HEAD';
  try {
    execFileSync('git', ['rev-parse', '--verify', 'MERGE_HEAD'], { cwd: repoRoot, stdio: 'ignore' });
    hostingRef = 'MERGE_HEAD';
  } catch {
    // An ordinary demo refresh starts from the existing publisher commit.
  }
  const hostingCommit = execFileSync('git', ['rev-parse', hostingRef], { cwd: repoRoot, encoding: 'utf8' }).trim();
  const published = JSON.parse(execFileSync('git', [
    'show', `${hostingCommit}:sites/d4da-com/doppler/release.json`,
  ], { cwd: repoRoot, encoding: 'utf8' }));
  const baseline = committedRuntimeIdentity(hostingCommit);
  if (JSON.stringify(baseline) !== JSON.stringify(actual)) {
    throw new Error('Legacy retained runtime differs from the committed publication; explicit runtime synchronization is required.');
  }
  const sourceCommit = published.runtime?.sourceCommit ?? published.sourceCommit;
  const sourceVersion = execFileSync('git', ['show', `${sourceCommit}:src/version.js`], {
    cwd: dopplerRoot, encoding: 'utf8',
  }).match(/export const DOPPLER_VERSION = '([^']+)';/)?.[1];
  if (sourceVersion !== actual.version) throw new Error('Legacy runtime source/version provenance cannot be established.');
  const frozen = frozenRuntimeIdentity(dopplerRoot, sourceCommit);
  if (JSON.stringify(frozen) !== JSON.stringify(actual)) throw new Error('Legacy runtime bytes differ from their frozen source publication.');
  return { sourceCommit, ...actual };
}

function assertCommittedSource(paths) {
  const changed = execFileSync('git', ['status', '--porcelain', '--', ...paths], {
    cwd: dopplerRoot, encoding: 'utf8',
  }).trim();
  if (changed) throw new Error(`Doppler publication source has uncommitted or untracked changes:\n${changed}`);
}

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
  const excludeDirectories = options.excludeDirectories ?? [];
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
      || excludeDirectories.some(directory => relativePath === directory || relativePath.startsWith(directory + path.sep))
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

function sanitizePublishedPaths(targetPath) {
  execFileSync(
    process.execPath,
    [
      path.resolve(repoRoot, 'scripts/check-publication-hygiene.mjs'),
      targetPath,
      '--write',
    ],
    {
      cwd: repoRoot,
      stdio: 'inherit',
    },
  );
}

// Doppler has one page, the Observatory at /observatory/ (owner, 2026-12-13:
// "yes I'd rather have a single page, defaulting to the simplest demo that we
// will tune"). The demo's index.html is a redirect to it, and demo/sw.js is a
// worker that clears the old demo's kept files and unregisters itself. Both are
// copied unchanged; /doppler/ keeps serving the runtime and the demo folder's
// styles, recorded example and recording reader that the one page loads.
function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => !['--demo-only', '--doppler-only', '--update-pin'].includes(arg))) {
    throw new Error('Supported options: --demo-only, --doppler-only, or --update-pin.');
  }
  const demoOnly = args.includes('--demo-only');
  const dopplerOnly = args.includes('--doppler-only');
  const updatePin = args.includes('--update-pin');
  if (demoOnly && dopplerOnly) throw new Error('Choose --demo-only or --doppler-only, not both.');
  ensureExists(dopplerRoot);
  ensureExists(dopplerTargetRoot);
  assertCommittedSource(demoOnly ? ['demo'] : ['demo', ...RUNTIME_PATHS]);
  const retainedRuntime = demoOnly ? retainedRuntimeReceipt() : null;
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dopplerRoot, encoding: 'utf8' }).trim();
  const pin = readDopplerPin(repoRoot);
  if (!updatePin) {
    const frozen = demoOnly ? null : frozenRuntimeIdentity(dopplerRoot, sourceCommit);
    assertPinnedDopplerSource({
      sourceCommit,
      sourceVersion: frozen?.version,
      sourceInventorySha256: frozen?.inventorySha256,
      retainedRuntime,
      demoOnly,
      pin,
    });
  }
  const writeRelease = () => {
    const runtime = retainedRuntime ?? { sourceCommit, ...runtimeIdentity(dopplerTargetRoot) };
    if (!updatePin) {
      assertPinnedDopplerSource({
        sourceCommit,
        sourceVersion: runtime.version,
        sourceInventorySha256: runtime.inventorySha256,
        retainedRuntime,
        demoOnly,
        pin,
      });
    } else {
      writeFileSync(DOPPLER_PIN_PATH, JSON.stringify({
        schema: 'd4da.hosted-doppler-pin/v1',
        demoSourceCommit: sourceCommit,
        runtime,
      }, null, 2) + '\n');
    }
    writeFileSync(path.resolve(dopplerTargetRoot, 'release.json'), JSON.stringify({
      application: 'doppler-demo',
      canonicalUrl: 'https://d4da.com/doppler/',
      sourceCommit,
      demoSourceCommit: sourceCommit,
      runtime,
      hostingRecipeSha256: createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
    }, null, 2) + '\n');
  };


  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'demo', 'demo', { excludeTopLevel: ['archive'] });
  if (!demoOnly) {
    syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'src', 'src');
    syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'tests/kernels', 'tests/kernels');
    for (const fixture of KERNEL_SUITE_FIXTURES) syncFile(dopplerRoot, dopplerTargetRoot, fixture, fixture);
    // This qualification fixture links to private, unsynchronized models/local
    // bytes. It cannot be published as a standalone vendor benchmark fixture.
    syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'benchmarks/vendors', 'benchmarks/vendors', {
      excludeDirectories: OMITTED_VENDOR_DIRECTORIES,
    });
  }
  syncFile(dopplerRoot, dopplerTargetRoot, 'demo/index.html', 'index.html');
  if (demoOnly) {
    // Resolve the refreshed UI against the runtime actually retained in this copy.
    // Missing imports fail here rather than silently upgrading the hosted runtime.
    sanitizePublishedPaths(path.resolve(dopplerTargetRoot, 'demo'));
    execFileSync(process.execPath, [
      path.resolve(dopplerRoot, 'tools/generate-demo-shell-manifest.js'),
      '--root', dopplerTargetRoot,
      '--url-prefix', '/doppler',
      '--cache-prefix', 'doppler-world-shell-',
    ], { cwd: repoRoot, stdio: 'inherit' });
    writeRelease();
    return;
  }
  syncFile(dopplerRoot, dopplerTargetRoot, 'models/catalog.json', 'models/catalog.json');
  syncFile(dopplerRoot, dopplerTargetRoot, 'LICENSE', 'LICENSE');
  syncFile(dopplerRoot, dopplerTargetRoot, 'NOTICE', 'NOTICE');



  sanitizePublishedPaths(dopplerTargetRoot);
  // Hash the hosted bytes after path rewriting and sanitization. The worker's
  // embedded shell, ESM manifest and budget receipt must describe one generation.
  execFileSync(process.execPath, [
    path.resolve(dopplerRoot, 'tools/generate-demo-shell-manifest.js'),
    '--root', dopplerTargetRoot,
    '--url-prefix', '/doppler',
    '--cache-prefix', 'doppler-world-shell-',
  ], { cwd: repoRoot, stdio: 'inherit' });
  writeRelease();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
