import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runtimeIdentity, frozenRuntimeIdentity, readDopplerPin } from './sync-world-doppler.mjs';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dopplerRoot = path.resolve(repoRoot, 'sites/d4da-com/doppler');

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

function checkPublishedLinks(directory) {
  for (const name of readdirSync(directory)) {
    const absolutePath = path.join(directory, name);
    const metadata = lstatSync(absolutePath);
    if (metadata.isDirectory()) checkPublishedLinks(absolutePath);
    else if (metadata.isSymbolicLink()) {
      const relativePath = path.relative(dopplerRoot, absolutePath);
      if (!existsSync(absolutePath)) fail(`dangling published symlink: doppler/${relativePath}`);
      const resolved = realpathSync(absolutePath);
      if (!resolved.startsWith(dopplerRoot + path.sep)) fail(`published symlink escapes Doppler: doppler/${relativePath}`);
    }
  }
}

checkPublishedLinks(dopplerRoot);

// Doppler has one page, /observatory/ (owner, 2026-12-13). The demo's old
// address is a redirect to it, and the demo's worker retires itself.
for (const page of ['index.html', 'demo/index.html']) {
  const html = read(`sites/d4da-com/doppler/${page}`);
  if (!html.includes("location.replace('/observatory/#model')")) fail(`${page} does not redirect to the one page`);
  if (/<script[^>]+src=/.test(html)) fail(`${page} still loads the retired demo page`);
}
for (const retired of ['demo/demo.js', 'demo/pwa.js', 'demo/models.js', 'demo/pwa-manifest.json']) {
  if (existsSync(path.resolve(dopplerRoot, retired))) fail(`hosted copy keeps the retired ${retired}`);
}

const release = JSON.parse(read('sites/d4da-com/doppler/release.json'));
const pin = readDopplerPin(repoRoot);
if (!/^[0-9a-f]{40}$/.test(release.demoSourceCommit ?? '') || release.sourceCommit !== release.demoSourceCommit) {
  fail('release does not identify the committed demo source');
}
const runtime = release.runtime;
if (!runtime || !/^[0-9a-f]{40}$/.test(runtime.sourceCommit ?? '') || !/^[0-9a-f]{64}$/.test(runtime.inventorySha256 ?? '')) {
  fail('release does not bind the retained runtime source and byte inventory');
}
if (release.demoSourceCommit !== pin.demoSourceCommit
  || runtime.sourceCommit !== pin.runtime.sourceCommit
  || runtime.version !== pin.runtime.version
  || runtime.inventorySha256 !== pin.runtime.inventorySha256) {
  fail(
    `release.json (${runtime.version} @ ${runtime.sourceCommit.slice(0, 8)}, ${runtime.inventorySha256.slice(0, 12)}) `
    + `differs from scripts/hosting-pins/doppler.json (${pin.runtime.version} @ ${pin.runtime.sourceCommit.slice(0, 8)}, ${pin.runtime.inventorySha256.slice(0, 12)})`,
  );
}
const actualRuntime = runtimeIdentity(dopplerRoot);
if (actualRuntime.version !== runtime.version || actualRuntime.inventorySha256 !== runtime.inventorySha256) {
  fail('hosted runtime bytes differ from the bound publication receipt');
}
const dopplerSourceRoot = path.resolve(process.env.DOPPLER_WORLD_SOURCE || path.resolve(repoRoot, '../doppler'));
const frozenRuntime = frozenRuntimeIdentity(dopplerSourceRoot, runtime.sourceCommit);
if (frozenRuntime.version !== runtime.version || frozenRuntime.inventorySha256 !== runtime.inventorySha256) {
  fail('retained runtime differs from the exact published bytes of its frozen source commit');
}
const recipeSha256 = createHash('sha256').update(read('scripts/sync-world-doppler.mjs')).digest('hex');
if (release.hostingRecipeSha256 !== recipeSha256) fail('release was generated with a different hosting recipe');
if (existsSync(path.resolve(dopplerRoot, 'demo/demo-core.js'))) {
  fail('hosted runtime retained the retired demo-core.js entrypoint');
}

const serviceWorkerSource = read('sites/d4da-com/doppler/demo/sw.js');
const shellManifestSource = read('sites/d4da-com/doppler/demo/generated-shell-manifest.js');
if (!/export const CACHE_NAME = 'doppler-world-shell-[0-9a-f]{16}';/.test(shellManifestSource)) {
  fail('shell manifest cache name is not content-addressed');
}
if (!/export const SHELL_MANIFEST_DIGEST = 'sha256:[0-9a-f]{64}';/.test(shellManifestSource)) {
  fail('shell manifest digest is not a SHA-256 identity');
}
if (shellManifestSource.includes('"/demo/') || shellManifestSource.includes('"/src/')) {
  fail('shell manifest contains paths outside the /doppler world scope');
}
const appShell = shellManifestSource.match(/^export const APP_SHELL = Object\.freeze\((\[[\s\S]*?\])\);$/m);
if (!appShell) fail('shell manifest is missing its asset list');
const shellPaths = JSON.parse(appShell[1]);
if (!shellPaths.includes('/doppler/src/index-browser.js')) fail('shell manifest is missing the runtime entrypoint');
for (const url of shellPaths) {
  if (!/^\/doppler\/(?:demo|src)\//.test(url) || url.split('/').some((part) => part === '..')) {
    fail(`shell asset URL is outside the hosted demo or runtime: ${url}`);
  }
  const asset = path.resolve(dopplerRoot, url.slice('/doppler/'.length));
  if (!existsSync(asset) || !statSync(asset).isFile() || statSync(asset).size < 1) {
    fail(`shell asset is not a non-empty file: ${url}`);
  }
}
for (const requiredSource of [
  "'doppler-world-shell-'",
  'self.registration.unregister()',
]) {
  if (!serviceWorkerSource.includes(requiredSource)) {
    fail(`retired service worker is missing ${requiredSource}`);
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

console.log(`Doppler world hosting contract passed: ${shellPaths.length} shell assets checked; runtime ${runtime.version} (${runtime.sourceCommit.slice(0, 8)}); demo ${release.demoSourceCommit.slice(0, 8)}`);
