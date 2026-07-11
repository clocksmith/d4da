import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dopplerRoot = path.resolve(repoRoot, 'sites/d4da-com/doppler');

const reportedModulePaths = [
  'src/inference/pipelines/text/execution-runtime-builders.js',
  'src/config/transforms/execution-graph-transforms.js',
  'src/tooling/source-runtime-bundle.js',
  'src/gpu/kernels/matmul-selection.js',
  'src/inference/kv-cache/mixed-geometry.js',
];

function fail(message) {
  throw new Error(`Doppler world hosting contract: ${message}`);
}

function read(relativePath) {
  const absolutePath = path.resolve(repoRoot, relativePath);
  if (!existsSync(absolutePath)) {
    fail(`missing ${relativePath}`);
  }
  return readFileSync(absolutePath, 'utf8');
}

for (const relativePath of reportedModulePaths) {
  const absolutePath = path.resolve(dopplerRoot, relativePath);
  if (!existsSync(absolutePath) || !statSync(absolutePath).isFile() || statSync(absolutePath).size < 1) {
    fail(`reported module is not a non-empty file: doppler/${relativePath}`);
  }
}

const indexHtml = read('sites/d4da-com/doppler/index.html');
if (!indexHtml.includes('data-world-doppler-bootstrap')) {
  fail('index.html is missing the bounded module bootstrap');
}
if (!indexHtml.includes("script.src = '/doppler/demo/demo.js';")) {
  fail('bounded module bootstrap does not load the canonical entry URL');
}
if (indexHtml.includes('/doppler/doppler/')) {
  fail('index.html contains a doubled Doppler route prefix');
}
if (indexHtml.includes('<script type="module" src="/doppler/demo/demo.js"></script>')) {
  fail('index.html still bypasses the bounded module bootstrap');
}

const pwaSource = read('sites/d4da-com/doppler/demo/pwa.js');
if (!pwaSource.includes("const DEMO_SCOPE = '/doppler/';")) {
  fail('service worker scope does not cover /doppler/src/');
}

const modelsSource = read('sites/d4da-com/doppler/demo/models.js');
if (!modelsSource.includes('const localBaseUrls = new Map();')) {
  fail('hosted model catalog still probes omitted /models/local artifacts');
}
if (modelsSource.includes('resolveLocalCatalogSourceMap(models, fetch, origin)')) {
  fail('hosted model catalog retained the local artifact probe call');
}

const serviceWorkerSource = read('sites/d4da-com/doppler/demo/sw.js');
if (!/const CACHE_NAME = 'doppler-world-shell-[0-9a-f]{12}';/.test(serviceWorkerSource)) {
  fail('service worker cache name is not content-addressed');
}
for (const requiredSource of [
  "url.pathname.startsWith('/doppler/src/')",
  'RETRYABLE_STATUS_CODES = new Set([502, 503, 504])',
  'fetchWithRetry(request)',
]) {
  if (!serviceWorkerSource.includes(requiredSource)) {
    fail(`service worker is missing ${requiredSource}`);
  }
}

const firebaseConfig = JSON.parse(read('firebase.json'));
const worldHosting = firebaseConfig.hosting?.find((entry) => entry.target === 'world');
if (!worldHosting) {
  fail('firebase.json has no world hosting target');
}

const sourceHeader = worldHosting.headers?.find((entry) => entry.source === '/doppler/src/**');
const sourceCacheControl = sourceHeader?.headers?.find((entry) => entry.key === 'Cache-Control')?.value ?? '';
if (!sourceCacheControl.includes('stale-if-error=')) {
  fail('/doppler/src/** is missing stale-if-error cache handling');
}

const serviceWorkerHeader = worldHosting.headers?.find((entry) => entry.source === '/doppler/demo/sw.js');
const allowedScope = serviceWorkerHeader?.headers?.find((entry) => entry.key === 'Service-Worker-Allowed')?.value;
if (allowedScope !== '/doppler/') {
  fail('service worker response does not allow /doppler/ scope');
}

console.log(`Doppler world hosting contract passed: ${reportedModulePaths.length} reported modules checked`);
