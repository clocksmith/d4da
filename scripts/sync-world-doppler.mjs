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
import { createHash } from 'node:crypto';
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

function buildTrackedContentDigest(sourceRoot, sourceRelatives) {
  const trackedFiles = execFileSync(
    'git',
    ['-C', sourceRoot, 'ls-files', '-z', '--', ...sourceRelatives],
    { encoding: 'utf8' },
  ).split('\0').filter(Boolean).sort();
  const hash = createHash('sha256');
  for (const repoRelative of trackedFiles) {
    const sourceFile = path.resolve(sourceRoot, repoRelative);
    hash.update(repoRelative);
    hash.update('\0');
    hash.update(lstatSync(sourceFile).isSymbolicLink()
      ? readlinkSync(sourceFile)
      : readFileSync(sourceFile));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

const WORLD_DEMO_HTML_REPLACEMENTS = [
  ['/demo/', '/doppler/demo/'],
  ['/src/', '/doppler/src/'],
  [
    '<script type="module" src="/doppler/demo/demo.js"></script>',
    `<script data-world-doppler-bootstrap>
(() => {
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
  ["const DEMO_SCOPE = '/demo/';", "const DEMO_SCOPE = '/doppler/';"],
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
  const shellDigest = buildTrackedContentDigest(dopplerRoot, ['demo', 'src']);
  return [
    [
      /const CACHE_NAME = 'doppler-demo-shell-v\d+';/g,
      `const CACHE_NAME = 'doppler-world-shell-${shellDigest}';`,
    ],
    ['/demo/', '/doppler/demo/'],
    ['/src/', '/doppler/src/'],
    [
      'async function networkFirstNavigation(request) {',
      `${WORLD_DEMO_SW_RETRY_HELPER}\nasync function networkFirstNavigation(request) {`,
    ],
    ['const response = await fetch(request);', 'const response = await fetchWithRetry(request);'],
    ['const networkFetch = fetch(request)', 'const networkFetch = fetchWithRetry(request)'],
  ];
}

const WORLD_DEMO_MODELS_REPLACEMENTS = [
  ["new URL('/models/catalog.json', window.location.origin)", "new URL('/doppler/models/catalog.json', window.location.origin)"],
  ["new URL(`/models/local/${encodeURIComponent(modelId.trim())}`, normalizedOrigin)", "new URL(`/doppler/models/local/${encodeURIComponent(modelId.trim())}`, normalizedOrigin)"],
  [
    'const localBaseUrls = await resolveLocalCatalogSourceMap(models, fetch, origin);',
    'const localBaseUrls = new Map();',
  ],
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
  resetTarget(doeTargetRoot);
  mkdirSync(doeTargetRoot, { recursive: true });

  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'demo', 'demo', { excludeTopLevel: ['archive'] });
  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'src', 'src');
  syncTrackedDirectory(dopplerRoot, dopplerTargetRoot, 'benchmarks/vendors', 'benchmarks/vendors');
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
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/models.js', 'demo/models.js', WORLD_DEMO_MODELS_REPLACEMENTS);
  syncTextFileWithReplacements(dopplerRoot, dopplerTargetRoot, 'demo/demo-core.js', 'demo/demo-core.js', WORLD_DEMO_CORE_REPLACEMENTS);
  syncFile(dopplerRoot, dopplerTargetRoot, 'models/catalog.json', 'models/catalog.json');
  syncFile(dopplerRoot, dopplerTargetRoot, 'LICENSE', 'LICENSE');
  syncFile(dopplerRoot, dopplerTargetRoot, 'NOTICE', 'NOTICE');

  syncFile(doeRoot, doeTargetRoot, 'fawn-start.html', 'fawn-start.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-heavy-particles.html', 'fawn-heavy-particles.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-magnetic-fluids.html', 'fawn-magnetic-fluids.html');
  syncFile(doeRoot, doeTargetRoot, 'fawn-prismatic-fluids.html', 'fawn-prismatic-fluids.html');
}

main();
