import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(root, '../fawn/browser/chromium/resources');
const output = path.join(root, '.fawn-hosting');
const dreamvisionFiles = JSON.parse(readFileSync(path.join(source, 'dreamvision/package-assets.json'), 'utf8'));
const files = [
  'fawn-cycle.js',
  'fawn-camera.js',
  'fawn-person.js',
  'fawn-person.bin',
  'fawn-person.LICENSE.txt',
  'fawn-portrait.js',
  'fawn-portrait-worker.js',
  'fawn-drawing.js',
  'fawn-voice.js',
  'fawn-voice-worklet.js',
  'fawn-voice-worklet.LICENSE.txt',
  'fawn-dreamvision.js',
  'fawn-cycle-clock.js',
  'fawn-cycle-interaction.js',
  'fawn-cycle-gpu.js',
  'fawn-cycle-transfers.js',
  'fawn-scenes.js',
  'fawn-silk.js',
  'fawn-scene-passes.js',
  'fawn-parcels.js',
  'fawn-parcel-renderer.js',
  'fawn-flow-shaders.js',
  'fawn-wave-shaders.js',
  'fawn-formation.js',
  'fawn-icon.svg',
  'fawn-ui.css',
  ...dreamvisionFiles.map(file => 'dreamvision/' + file),
];

// One authored page and direct modules; legacy URLs are Firebase rewrites.
const html = readFileSync(path.join(source, 'fawn-cycle.html'), 'utf8');
rmSync(output, { force: true, recursive: true });
mkdirSync(path.join(output, 'demo'), { recursive: true });
for (const file of files) {
  const target = path.join(output, file);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(path.join(source, file), target);
}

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
const migrated = html.replace('</body>', '<script src="/fawn-domain-migration.js"></script>\n</body>');
if (migrated === html) throw new Error('Missing body end in fawn-cycle.html');
writeFileSync(path.join(output, 'index.html'), migrated);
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
const demoSourceDirty = execFileSync('git', ['status', '--porcelain', '--', 'browser/chromium/resources'], { cwd: path.join(root, '../fawn'), encoding: 'utf8' }).trim() !== '';
const demoSourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path.join(root, '../fawn'), encoding: 'utf8' }).trim();
writeFileSync(path.join(output, 'release.json'), JSON.stringify({
  sourceCommit, demoSourceCommit, demoSourceDirty, application: 'fawn-demo', canonicalUrl: 'https://canvascontext.com/',
}, null, 2) + '\n');
console.log(`Packaged Fawn demo from Fawn ${demoSourceCommit}: ${output}`);
