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
  const changed = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', ...paths], {
    cwd: dopplerRoot, encoding: 'utf8',
  }).trim();
  if (changed) throw new Error(`Doppler publication source has uncommitted changes: ${changed}`);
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

const WORLD_DEMO_HTML_REPLACEMENTS = [
  ['/demo/', '/doppler/demo/'],
  ['/src/', '/doppler/src/'],
  [
    '<script type="module" src="/doppler/demo/demo.js"></script>',
    `<script data-world-doppler-bootstrap>
(() => {
  // Registration must not depend on the application module graph: a stale
  // import can fail before initPwa runs. Re-register the exact Doppler scope
  // as a module; the browser can replace a classic worker without unregistering.
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/doppler/demo/sw.js', {
      scope: '/doppler/',
      type: 'module',
      updateViaCache: 'none',
    }).catch((error) => {
      console.warn('Doppler bootstrap: module worker registration failed', error);
    });
  }
  const retryKey = 'doppler-world-module-retry';
  const maxRetries = 2;
  const script = document.createElement('script');
  script.type = 'module';
  script.src = '/doppler/demo/demo.js';
  script.addEventListener('load', () => {
    sessionStorage.removeItem(retryKey);
  });
  script.addEventListener('error', () => {
    const retryCount = Number.parseInt(sessionStorage.getItem(retryKey) ?? '0', 10);
    if (retryCount < maxRetries) {
      sessionStorage.setItem(retryKey, String(retryCount + 1));
      const retryUrl = new URL(window.location.href);
      retryUrl.searchParams.set('module-retry', String(retryCount + 1));
      window.location.replace(retryUrl);
      return;
    }
    sessionStorage.removeItem(retryKey);
    const status = document.getElementById('boot-status');
    const error = document.getElementById('boot-error');
    if (status) status.textContent = 'Initialization failed';
    if (error) {
      error.textContent = 'Unable to load Doppler runtime modules. Reload to retry.';
      error.hidden = false;
    }
  });
  document.body.append(script);
})();
</script>`,
  ],
];

const WORLD_DEMO_PWA_REPLACEMENTS = [
  ["const DEMO_SCOPE = new URL('./', window.location.href).pathname;", "const DEMO_SCOPE = '/doppler/';"],
  ['/demo/', '/doppler/demo/'],
];

const WORLD_DEMO_SW_RETRY_HELPER = `const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);
const NETWORK_RETRY_DELAYS_MS = [150, 500];

function waitForRetry(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function fetchWithRetry(request) {
  let lastError = null;
  for (let attempt = 0; attempt <= NETWORK_RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) {
      await waitForRetry(NETWORK_RETRY_DELAYS_MS[attempt - 1]);
    }
    try {
      const response = await fetch(request, attempt > 0 ? { cache: 'reload' } : undefined);
      if (!RETRYABLE_STATUS_CODES.has(response.status) || attempt === NETWORK_RETRY_DELAYS_MS.length) {
        return response;
      }
    } catch (error) {
      lastError = error;
      if (attempt === NETWORK_RETRY_DELAYS_MS.length) {
        throw error;
      }
    }
  }
  throw lastError ?? new Error('Doppler module fetch failed');
}
`;

function buildWorldDemoServiceWorkerReplacements() {
  return [
    ['/demo/', '/doppler/demo/'],
    ['/src/', '/doppler/src/'],
    ['doppler-demo-shell-', 'doppler-world-shell-'],
    [
      'async function networkFirstNavigation(request) {',
      `${WORLD_DEMO_SW_RETRY_HELPER}\nasync function networkFirstNavigation(request) {`,
    ],
    ['const response = await fetch(request);', 'const response = await fetchWithRetry(request);'],
    ['const networkFetch = fetch(request)', 'const networkFetch = fetchWithRetry(request)'],
  ];
}

function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => !['--demo-only', '--doppler-only'].includes(arg))) {
    throw new Error('Supported options: --demo-only or --doppler-only.');
  }
  const demoOnly = args.includes('--demo-only');
  const dopplerOnly = args.includes('--doppler-only');
  if (demoOnly && dopplerOnly) throw new Error('Choose --demo-only or --doppler-only, not both.');
  ensureExists(dopplerRoot);
  ensureExists(dopplerTargetRoot);
  assertCommittedSource(demoOnly ? ['demo'] : ['demo', ...RUNTIME_PATHS]);
  const retainedRuntime = demoOnly ? retainedRuntimeReceipt() : null;
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dopplerRoot, encoding: 'utf8' }).trim();
  const writeRelease = () => writeFileSync(path.resolve(dopplerTargetRoot, 'release.json'), JSON.stringify({
    application: 'doppler-demo',
    canonicalUrl: 'https://d4da.com/doppler/',
    sourceCommit,
    demoSourceCommit: sourceCommit,
    runtime: retainedRuntime ?? { sourceCommit, ...runtimeIdentity(dopplerTargetRoot) },
    hostingRecipeSha256: createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
  }, null, 2) + '\n');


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
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/index.html', 'index.html', WORLD_DEMO_HTML_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/index.html', 'demo/index.html', WORLD_DEMO_HTML_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/pwa.js', 'demo/pwa.js', WORLD_DEMO_PWA_REPLACEMENTS);
  syncTextFileWithReplacements(
    dopplerRoot,
    dopplerTargetRoot,
    'demo/sw.js',
    'demo/sw.js',
    buildWorldDemoServiceWorkerReplacements(),
  );
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/pwa-manifest.json', 'demo/pwa-manifest.json', WORLD_DEMO_PWA_REPLACEMENTS);
  const manifestPath = path.resolve(dopplerTargetRoot, 'demo/pwa-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.id = '/doppler/';
  manifest.start_url = '/doppler/';
  manifest.scope = '/doppler/';
  for (const shortcut of manifest.shortcuts) shortcut.url = shortcut.url.replace('/doppler/demo/index.html', '/doppler/');
  for (const handler of manifest.file_handlers) handler.action = handler.action.replace('/doppler/demo/index.html', '/doppler/');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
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
  syncFile(dopplerRoot, dopplerTargetRoot, 'demo/models.js', 'demo/models.js');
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
