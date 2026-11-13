// Publishes the Doppler observatory prototype into d4da/sites/d4da-com/observatory/.
//
// This file belongs in d4da/scripts/. Its copy of record is kept in the private
// hatch repo at hatch/doppler-observatory/hosting/, beside the pages it publishes.
//
// Two things are copied:
//
// 1. The Run, Explore and Compare pages and their config files, from an explicit
//    list, so nothing else in that folder can be published by accident. The
//    front page (index.html, and index-preview.html on the preview runtime) is composed here from the demo
//    page d4da hosts at /doppler/demo/, so its markup always matches the demo
//    modules it loads; the composer is the one in the hatch folder.
// 2. A preview copy of the Doppler runtime under observatory/runtime-preview/,
//    from the committed files of the sibling Doppler checkout. It is a newer
//    build than the runtime d4da hosts at /doppler/ and is not qualified. The
//    pages use it only when a visitor turns its switch on and picks it, and
//    its release.json says "preview" and names its commit. The demo at
//    /doppler/ and its runtime are not touched by this script.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';
import { hostedSync } from './hosted-sync.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

let sourceRoot = path.resolve(process.env.OBSERVATORY_WORLD_SOURCE || path.resolve(repoRoot, '../hatch/doppler-observatory'));
let dopplerRoot = path.resolve(process.env.DOPPLER_WORLD_SOURCE || path.resolve(repoRoot, '../doppler'));
const sync = hostedSync(repoRoot, 'observatory', { observatory: sourceRoot, doppler: dopplerRoot });
sourceRoot = sync.sourceRoots.observatory;
dopplerRoot = sync.sourceRoots.doppler;

// Published path -> source path. The server-side gate, the parked
// infrastructure ledger, tests and scripts are deliberately absent.
const FILES = {
  'benchmark.html': 'public/benchmark.html',
  'explore.html': 'public/explore.html',
  'compare.html': 'public/compare.html',
  'workspace.html': 'public/workspace.html',
  'workspace.css': 'public/workspace.css',
  'site.css': 'public/site.css',
  'site.js': 'public/site.js',
  'handoff.js': 'public/handoff.js',
  'flags.js': 'public/flags.js',
  'runtimes.js': 'public/runtimes.js',
  'protocol.js': 'public/protocol.js',
  'run.js': 'public/run.js',
  'shared-run.js': 'public/shared-run.js',
  'results.js': 'public/results.js',
  'benchmark.js': 'public/benchmark.js',
  'explore.js': 'public/explore.js',
  'compare-page.js': 'public/compare-page.js',
  'workspace.js': 'public/workspace.js',
  'viz/signals.js': 'public/viz/signals.js',
  'merged.js': 'public/merged.js',
  'sw.js': 'public/sw.js',
  'app-manifest.json': 'public/app-manifest.json',
  'selection.js': 'public/selection.js',
  'viz/provenance.js': 'public/viz/provenance.js',
  'viz/scale.js': 'public/viz/scale.js',
  'viz/dom.js': 'public/viz/dom.js',
  'viz/inspect.js': 'public/viz/inspect.js',
  'viz/gap.js': 'public/viz/gap.js',
  'viz/ribbon.js': 'public/viz/ribbon.js',
  'viz/track.js': 'public/viz/track.js',
  'viz/timeline.js': 'public/viz/timeline.js',
  'views/forest.js': 'public/views/forest.js',
  'views/journey.js': 'public/views/journey.js',
  'views/faultline.js': 'public/views/faultline.js',
  'views/concertina.js': 'public/views/concertina.js',
  'views/atlas.js': 'public/views/atlas.js',
  'views/attention.js': 'public/views/attention.js',
  'views/comparison-model.js': 'public/views/comparison-model.js',
  'views/gearbox.js': 'public/views/gearbox.js',
  'views/memory.js': 'public/views/memory.js',
  'views/spatial-data.js': 'public/views/spatial-data.js',
  'views/witness-data.js': 'public/views/witness-data.js',
  'views/witness-ui.js': 'public/views/witness-ui.js',
  'projection-contract.js': 'public/projection-contract.js',
  'config/flags.json': 'config/flags.json',
  'config/runtimes.json': 'config/runtimes.json',
  'config/protocols/device-benchmark.json': 'config/protocols/device-benchmark.json',
};
const PREVIEW = 'runtime-preview';
const PREVIEW_PATHS = ['src', 'models/catalog.json', 'LICENSE', 'NOTICE'];

const PRIVATE_IDENTIFIER = /\b(jupiter|mars)\b|tailscale|\.ts\.net\b|\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b|\/Users\/|\/home\/|\/run\/media\//i;
const TEXT_FILE = /\.(html|js|json|css|svg|txt|md)$/i;

// Scans the site's own pages. The runtime copy goes through d4da's
// publication-hygiene check instead, as the copy under /doppler/ does.
function privateIdentifierFindings(root, relative = '') {
  const findings = [];
  for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (child === PREVIEW) continue;
    if (entry.isDirectory()) findings.push(...privateIdentifierFindings(root, child));
    else if (TEXT_FILE.test(entry.name)) {
      const match = readFileSync(path.join(root, child), 'utf8').match(PRIVATE_IDENTIFIER);
      if (match) findings.push(`${child}: ${match[0]}`);
    }
  }
  return findings;
}

const git = (...args) => execFileSync('git', args, { cwd: dopplerRoot, encoding: 'utf8' }).trim();

function copyPages() {
  for (const [published, source] of Object.entries(FILES)) {
    const from = path.resolve(sourceRoot, source);
    if (!existsSync(from)) throw new Error(`Observatory source is missing ${source}.`);
    sync.copy(from, path.join(sync.staging, published));
  }
  // Every module a page imports must be in the list, or the page breaks when hosted.
  for (const published of Object.keys(FILES).filter((name) => name.endsWith('.js') || name.endsWith('.html'))) {
    const text = readFileSync(path.join(sync.staging, published), 'utf8');
    for (const [, specifier] of text.matchAll(/(?:from|import|src=|href=)\s*\(?['"](\.\/[^'"?]+\.(?:js|css))['"]/g)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(published), specifier));
      if (!FILES[target]) throw new Error(`${published} loads ${specifier}, which is not in the published list.`);
    }
  }
  // The pages take the RD design system and Doppler's styles from the hosted
  // demo, so each of those files must be among what d4da hosts under /doppler/.
  for (const published of Object.keys(FILES).filter((name) => name.endsWith('.html'))) {
    const text = readFileSync(path.join(sync.staging, published), 'utf8');
    for (const [, hostedPath] of text.matchAll(/(?:src=|href=)['"]\/doppler\/([^'"?#]+)['"]/g)) {
      if (!existsSync(path.join(repoRoot, 'sites/d4da-com/doppler', hostedPath))) throw new Error(`${published} loads /doppler/${hostedPath}, which d4da does not host.`);
    }
  }
  const findings = privateIdentifierFindings(sync.staging);
  if (findings.length) throw new Error(`Observatory output contains private identifiers:\n${findings.slice(0, 10).join('\n')}`);
}

// The merged page: the hosted demo's own page with this site's layer added.
async function composeMergedPages() {
  // The composer is an input like any other: recorded with the copy, then
  // taken out of what is published.
  const staged = path.join(sync.staging, '.compose-app.mjs');
  sync.copy(path.resolve(sourceRoot, 'scripts/compose-app.js'), staged);
  const { composeApp } = await import(pathToFileURL(staged).href);
  rmSync(staged);
  const hosted = path.join(repoRoot, 'sites/d4da-com/doppler');
  const demoHtml = readFileSync(path.join(hosted, 'demo/index.html'), 'utf8');
  const identity = JSON.parse(readFileSync(path.join(hosted, 'release.json'), 'utf8')).demoSourceCommit ?? null;
  // index.html is what the route opens on.
  for (const [name, runtime] of [['index.html', 'hosted'], ['index-preview.html', 'preview']]) {
    writeFileSync(path.join(sync.staging, name), composeApp(demoHtml, { runtime, identity }));
  }
  // What the offline worker keeps: the hosted demo's own shell list and this
  // site's files, under a version that changes when any of them does.
  const stagedShell = path.join(sync.staging, '.offline-shell.mjs');
  sync.copy(path.resolve(sourceRoot, 'scripts/offline-shell.js'), stagedShell);
  const { offlineShell, readDemoShell, digestFiles } = await import(pathToFileURL(stagedShell).href);
  rmSync(stagedShell);
  const siteFiles = [...Object.keys(FILES).filter((name) => name !== 'sw.js'), 'index.html'];
  const shell = offlineShell({ ...(await readDemoShell(hosted)), siteFiles, siteDigest: await digestFiles(sync.staging, siteFiles) });
  for (const file of shell.files.filter((name) => name.startsWith('/doppler/'))) {
    if (!existsSync(path.join(repoRoot, 'sites/d4da-com', file))) throw new Error(`The offline list names ${file}, which d4da does not host.`);
  }
  writeFileSync(path.join(sync.staging, 'offline-shell.json'), JSON.stringify(shell));
}

function copyPreviewRuntime() {
  // The preview is named by its commit, so it is built from a Git checkout and
  // from committed files only.
  if (!existsSync(path.join(dopplerRoot, '.git'))) throw new Error('The preview runtime is built from the Doppler Git checkout; a retained copy (--from) cannot name its commit.');
  const dirty = git('status', '--porcelain', '--', ...PREVIEW_PATHS);
  if (dirty) throw new Error(`The Doppler checkout has uncommitted changes in what would be published:\n${dirty.split('\n').slice(0, 10).join('\n')}`);
  for (const file of git('ls-files', '--', ...PREVIEW_PATHS).split('\n').filter(Boolean)) {
    // Hidden files are packaging notes, not runtime; hosting would not serve them anyway.
    if (file.split('/').some((part) => part.startsWith('.'))) continue;
    sync.copy(path.join(dopplerRoot, file), path.join(sync.staging, PREVIEW, file));
  }
  const version = readFileSync(path.join(sync.staging, PREVIEW, 'src', 'version.js'), 'utf8').match(/DOPPLER_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1];
  if (!version) throw new Error('The preview runtime does not state its version.');
  // "0.7.0 plus 9 commits": the same version number as a published package does
  // not mean the same bytes, so the label says how far past the release this is.
  let label = version;
  try {
    const ahead = git('describe', '--tags', '--always').match(/^v?(.+)-(\d+)-g[0-9a-f]+$/);
    if (ahead && ahead[1] === version) label = `${version} plus ${ahead[2]} commit${ahead[2] === '1' ? '' : 's'}`;
  } catch { /* without tags the plain version is all that can be said */ }
  mkdirSync(path.join(sync.staging, PREVIEW), { recursive: true });
  writeFileSync(path.join(sync.staging, PREVIEW, 'release.json'), `${JSON.stringify({
    application: 'doppler-observatory-runtime-preview',
    channel: 'preview',
    qualified: false,
    notice: 'A preview build of the Doppler runtime for the Observatory prototype. It is not the published package of the same version number and has not been qualified.',
    runtime: { sourceCommit: git('rev-parse', 'HEAD'), version, label },
  }, null, 2)}\n`);
}

try { copyPages(); await composeMergedPages(); copyPreviewRuntime(); sync.finish(); }
catch (error) { sync.fail(error); throw error; }
