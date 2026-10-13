import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(root, '../doe/browser/chromium/resources');
const output = path.join(root, '.fawn-hosting');
const files = [
  'fawn-cycle.html',
  'fawn-cycle.js',
  'fawn-cycle-clock.js',
  'fawn-cycle-gpu.js',
  'fawn-cycle-transfers.js',
  'fawn-parcels.js',
  'fawn-parcel-renderer.js',
  'fawn-shaders.js',
  'fawn-start.html',
  'fawn-magnetic-fluids.html',
  'fawn-prismatic-fluids.html',
  'fawn-formation.js',
  'fawn-icon.svg',
];

// Shader imports are generated from the retained Doe demos; reject stale projection bytes.
execFileSync(process.execPath, ['browser/chromium/scripts/build-fawn-shaders.js', '--check'],
  { cwd: path.join(root, '../doe'), stdio: 'pipe' });
// Public legacy filenames alias the single canvas. Standalone benchmark pages stay in Doe.
// Read the complete input before replacing the generated output.
const pages = new Map(files.filter(file => file.endsWith('.html'))
  .map(file => [file, readFileSync(path.join(source, 'fawn-cycle.html'), 'utf8')]));
rmSync(output, { force: true, recursive: true });
mkdirSync(path.join(output, 'demo'), { recursive: true });
for (const file of files) copyFileSync(path.join(source, file), path.join(output, file));

// An existing Doppler installation can control this origin's root. Retire only
// its worker and shell caches; preserve IndexedDB, OPFS, and downloaded models.
const migration = `if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(async registrations => {
    for (const registration of registrations) {
      const worker = registration.active ?? registration.waiting ?? registration.installing;
      if (worker && new URL(worker.scriptURL).pathname === '/demo/sw.js') {
        await registration.update().catch(() => {});
        await registration.unregister();
      }
    }
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(names.filter(name => name.startsWith('doppler-demo-shell-'))
        .map(name => caches.delete(name)));
    }
  }).catch(error => console.warn('Fawn: could not retire the previous demo worker', error));
}
`;
writeFileSync(path.join(output, 'fawn-domain-migration.js'), migration);
for (const [file, html] of pages) {
  const migrated = html.replace('</body>', '<script src="/fawn-domain-migration.js"></script>\n</body>');
  if (migrated === html) throw new Error(`Missing body end in ${file}`);
  writeFileSync(path.join(output, file), migrated);
}
copyFileSync(path.join(output, 'fawn-cycle.html'), path.join(output, 'index.html'));
writeFileSync(path.join(output, 'demo/sw.js'), `self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('doppler-demo-shell-'))
      .map(name => caches.delete(name)));
    await self.registration.unregister();
  })());
});
`);
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const demoSourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path.join(root, '../doe'), encoding: 'utf8' }).trim();
writeFileSync(path.join(output, 'release.json'), JSON.stringify({
  sourceCommit, demoSourceCommit, application: 'fawn-demo', canonicalUrl: 'https://canvascontext.com/',
}, null, 2) + '\n');
console.log(`Packaged Fawn demo from Doe ${demoSourceCommit}: ${output}`);
