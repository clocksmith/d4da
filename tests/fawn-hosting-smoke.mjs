import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const root = new URL('../.fawn-hosting/', import.meta.url);
const aliases = new Map(JSON.parse(await readFile(new URL('../firebase.fawn.json', import.meta.url), 'utf8')).hosting.rewrites.map(rule => [rule.source, rule.destination]));
let migrated = false;
const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (!migrated) {
    response.setHeader('Cache-Control', 'no-store');
    if (pathname === '/demo/sw.js') {
      response.setHeader('Content-Type', 'text/javascript');
      response.setHeader('Service-Worker-Allowed', '/');
      response.end("self.addEventListener('install', e => e.waitUntil(self.skipWaiting())); self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));");
    } else response.end('<title>Doppler</title><p>Previous demo</p>');
    return;
  }
  try {
    const target = new URL('.' + (aliases.get(pathname) ?? (pathname === '/' ? '/index.html' : pathname)), root);
    if (!target.href.startsWith(root.href)) throw new Error('Outside public root');
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
    const extension = pathname.slice(pathname.lastIndexOf('.'));
    response.setHeader('Content-Type', types[extension] ?? 'text/html');
    response.setHeader('Cache-Control', 'no-store');
    if (pathname === '/demo/sw.js') response.setHeader('Service-Worker-Allowed', '/');
    response.end(await readFile(target));
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const localOrigin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.FAWN_CHROME_ARGS ? JSON.parse(process.env.FAWN_CHROME_ARGS) : ['--enable-unsafe-webgpu'] });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(localOrigin);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/demo/sw.js', { scope: '/', type: 'module' });
    await navigator.serviceWorker.ready;
    await caches.open('doppler-demo-shell-old');
    await caches.open('user-model-cache');
    localStorage.setItem('user-model-marker', 'preserved');
    const directory = await navigator.storage.getDirectory();
    const file = await directory.getFileHandle('model-marker', { create: true });
    const writer = await file.createWritable();
    await writer.write('preserved');
    await writer.close();
  });
  migrated = true;
  await page.reload();
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).filter(name => name.startsWith('doppler-demo-shell-')))).toEqual([]);
  assert.deepEqual(await page.evaluate(async () => ({
    caches: await caches.keys(),
    local: localStorage.getItem('user-model-marker'),
    opfs: await (await (await navigator.storage.getDirectory()).getFileHandle('model-marker')).getFile().then(file => file.text()),
  })), { caches: ['user-model-cache'], local: 'preserved', opfs: 'preserved' });
  console.log('Previous Doppler worker and shell caches retired; model cache, local storage, and OPFS preserved.');
  await context.close();

  const origin = process.env.FAWN_HOSTING_ORIGIN || localOrigin;
  for (const [route, title] of [['/', 'Fawn GPU demos'], ['/fawn-cycle.html', 'Fawn GPU demos'], ['/fawn-start.html', 'Fawn GPU demos'],
    ['/fawn-magnetic-fluids.html', 'Fawn GPU demos'], ['/fawn-prismatic-fluids.html', 'Fawn GPU demos']]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await page.goto(origin + route);
    await expect(page.locator('#status')).toHaveText('WebGPU active', { timeout: 30000 });
    await expect(page.locator('#frame')).toHaveText(/\d+ fps/, { timeout: 30000 });
    assert.equal(await page.title(), title);
    assert.equal(await page.locator('#effect').textContent(), 'Flows');
    assert.equal(await page.locator('#count-select').inputValue(), '65536');
    assert.match(await page.locator('#load').textContent(), /65,536 cells \/ 65,536 particles · 4 steps/);
    assert.equal(await page.locator('.demo-switcher').count(), 0);
    const controls = page.getByRole('navigation', { name: 'Demo controls' });
    const restart = controls.getByRole('button', { name: 'Restart animation' });
    const settings = controls.locator('#canvas-settings > summary');
    await expect(controls.getByRole('button', { name: 'Camera', exact: true })).toBeEnabled();
    assert.equal(await controls.locator('#mic, #voices, #listen').count(), 0);
    await expect(controls.getByRole('button', { name: 'Record', exact: true })).toBeEnabled();
    await settings.click();
    await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
    await expect(restart).toBeEnabled();
    await expect(restart).toHaveCSS('min-height', '44px');
    await settings.click();
    await expect(page.locator('#drawing-scene option[value="dreamvision"]')).toHaveText('DreamVision');
    await expect(page.getByRole('button', { name: 'Try gravity' })).toBeHidden();
    assert.equal(await controls.locator('#canvas-settings > summary').getAttribute('aria-label'), 'More');
    assert.deepEqual(await controls.locator('#effects button').allTextContents(), ['Flows', 'Magnets', 'Particles']);
    assert.equal(await page.locator('canvas#view').count(), 1);
    assert.equal(await page.locator('.project-link').textContent(), 'GitHub');
    await expect(controls.locator('#fps-graph')).toBeHidden();
    const centers = await page.locator('header .brand, header .metrics .project-link').evaluateAll(elements => elements.map(e => { const r = e.getBoundingClientRect(); return r.y + r.height / 2; }));
    assert.equal(centers.length, 2);
    assert.ok(Math.max(...centers) - Math.min(...centers) < 2, 'Brand and GitHub share a header row');
    await expect(page.locator('.details-panel #load, .details-panel #workload')).toBeHidden();
    if (route === '/') {
      // Observe a real scene change so a no-op Restart cannot pass.
      await expect(page.locator('#effect')).toHaveText('Magnets', { timeout: 90000 });
      await settings.click();
      await controls.getByRole('button', { name: 'Pause', exact: true }).click();
      await expect(page.locator('#frame')).toHaveText('Paused');
      await restart.click();
      await expect(page.locator('#effect')).toHaveText('Flows');
      await expect(page.locator('#status')).toHaveText('Paused');
      await controls.getByRole('button', { name: 'Resume' }).click();
      await settings.click();
      await expect(page.locator('#frame')).toHaveText(/\d+ fps/, { timeout: 30000 });
    }
    await page.locator('#view').press('Space');
    await controls.locator('#canvas-settings > summary').click();
    await expect(controls.locator('#fps-graph')).toBeVisible();
    assert.deepEqual(await page.locator('#formation-select option').allTextContents(), ['Free', 'Branded']);
    assert.deepEqual(await page.locator('.settings label').evaluateAll(labels => labels.map(label => label.firstChild.textContent)), ['Effect', 'Formation', 'Hand force', 'Particles', 'Steps']);
    assert.deepEqual(await page.locator('#steps-select option').allTextContents(), ['1', '2', '4', '8']);
    await page.selectOption('#count-select', '16384');
    await page.selectOption('#steps-select', '8');
    assert.match(await page.locator('#load').textContent(), /16,384 cells \/ 16,384 particles · 8 steps/);
    await page.selectOption('#formation-select', 'free');
    assert.equal(await page.locator('#status').textContent(), 'Paused');
    await page.selectOption('#formation-select', 'branded');
    await controls.locator('#canvas-settings > summary').click();
    await page.locator('#view').press('r');
    assert.equal(await page.locator('#status').textContent(), 'Paused');
    await page.locator('#view').press('Space');
    assert.deepEqual(errors, [], route);
    console.log(`Fawn rendered and reset: ${origin}${route}`);
    await context.close();
  }
  for (const viewport of [{ width: 320, height: 570 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await expect(page.locator('#status')).toHaveText('Paused', { timeout: 30000 });
    const settings = page.locator('#canvas-settings > summary');
    await settings.tap();
    await page.getByRole('button', { name: 'Resume' }).tap();
    await expect(page.locator('#frame')).toHaveText(/\d+ fps/, { timeout: 30000 });
    assert.equal(await page.locator('#count-select').inputValue(),
      await page.evaluate(() => String(FawnFormation.WORKLOAD.mobileCycleCount)), 'Mobile starts at the mobile default');
    assert.equal(await page.locator('#steps-select').inputValue(), '2');
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    await page.getByRole('button', { name: 'Restart animation' }).tap();
    await settings.tap();
    await expect(page.locator('#status')).toHaveText('Paused');
    await expect(page.locator('#gesture')).toBeHidden();
    const controlPosition = () => page.locator('#camera, #canvas-settings > summary').evaluateAll(controls =>
      controls.map(control => {
        const rect = control.getBoundingClientRect();
        return { left: rect.left, bottomInset: innerHeight - rect.bottom, width: rect.width };
      }));
    const anchor = await controlPosition();
    await settings.tap();
    await page.getByRole('button', { name: 'Draw', exact: true }).tap();
    assert.deepEqual(await controlPosition(), anchor, 'Draw actions do not move the main toolbar');
    await page.setViewportSize({ ...viewport, height: viewport.height - 110 });
    assert.deepEqual(await controlPosition(), anchor, 'A shorter viewport preserves the toolbar anchor');
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    assert.deepEqual(await controlPosition(), anchor);
    await page.setViewportSize(viewport);
    await page.locator('#canvas-settings > summary').click();
    await page.selectOption('#count-select', '4096');
    await page.setViewportSize({ width: viewport.height, height: viewport.width });
    assert.equal(await page.locator('#count-select').inputValue(), '4096', 'Rotation preserves explicit workload selection');
    await page.locator('#view').press('r');
    assert.equal(await page.locator('#count-select').inputValue(), '4096');
    assert.deepEqual(errors, []);
    console.log(`Fawn mobile default and manual selection: ${viewport.width} × ${viewport.height}`);
    await context.close();
  }
  const dreamvision = await browser.newPage({ reducedMotion: 'reduce' });
  try {
    await dreamvision.addInitScript(() => {
      const createBuffer = GPUDevice.prototype.createBuffer;
      const parcels = new Map();
      let cycleDevice;
      GPUDevice.prototype.createBuffer = function (descriptor) {
        const buffer = createBuffer.call(this, descriptor);
        if (descriptor.label?.startsWith('Cycle parcels ') || descriptor.label === 'Cycle logo targets') {
          cycleDevice = this;
          parcels.set(descriptor.label, buffer);
        }
        return buffer;
      };
      window.cycleParticleHashes = async () => {
        const hashes = [];
        for (const parcel of parcels.values()) {
          const readback = cycleDevice.createBuffer({
            size: parcel.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const encoder = cycleDevice.createCommandEncoder();
          encoder.copyBufferToBuffer(parcel, 0, readback, 0, parcel.size);
          cycleDevice.queue.submit([encoder.finish()]);
          await readback.mapAsync(GPUMapMode.READ);
          hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', readback.getMappedRange()))));
          readback.unmap();
          readback.destroy();
        }
        return hashes;
      };
    });
    const errors = [];
    dreamvision.on('pageerror', error => errors.push(error.message));
    await dreamvision.goto(origin);
    await expect(dreamvision.locator('#status')).toHaveText('Paused', { timeout: 30000 });
    const more = dreamvision.locator('#canvas-settings > summary');
    const effect = async value => {
      await more.click();
      await dreamvision.selectOption('#drawing-scene', value);
      await more.click();
    };
    await more.click();
    await dreamvision.locator('#draw').click();
    await dreamvision.locator('#view').click({ position: { x: 300, y: 160 } });
    await expect(dreamvision.locator('body')).toHaveClass(/\bdrawing\b/);
    await dreamvision.locator('#move').click();
    const cycleBefore = await dreamvision.evaluate(() => cycleParticleHashes());
    assert.equal(cycleBefore.length, 3);
    await effect('dreamvision');
    await expect(dreamvision).toHaveURL(new URL('/', origin).href);
    await expect(dreamvision.locator('#effect')).toHaveText('DreamVision');
    await expect(dreamvision.locator('#dream-status')).toContainText('Ready.');
    const pixels = canvas => canvas.evaluate(node => node.toDataURL());
    const original = dreamvision.locator('#dream-canvas');
    const before = await pixels(original);
    const tryBoth = dreamvision.getByRole('button', { name: 'Try gravity' });
    const previews = dreamvision.locator('#dream-choices canvas');
    await tryBoth.click();
    await expect(previews).toHaveCount(2);
    assert.notEqual(await pixels(previews.first()), await pixels(previews.last()));
    assert.equal(await pixels(original), before);
    await dreamvision.getByRole('button', { name: 'Discard' }).click();
    assert.equal(await pixels(original), before);
    await tryBoth.click();
    const apply = dreamvision.locator('#dream-choices button:enabled').first();
    const selected = await pixels(apply.locator('..').locator('canvas'));
    await apply.click();
    await expect(dreamvision.locator('#dream-status')).toContainText('all six frames');
    assert.equal(await pixels(original), selected);
    await effect('');
    await expect(tryBoth).toBeHidden();
    await expect(dreamvision.locator('#dream-choices')).toBeHidden();
    await expect(dreamvision.locator('#restore-fawn')).toBeVisible();
    await expect(dreamvision.locator('#status')).toHaveText('Paused');
    assert.deepEqual(await dreamvision.evaluate(() => cycleParticleHashes()), cycleBefore);
    await effect('dreamvision');
    await expect(tryBoth).toBeEnabled();
    await tryBoth.click();
    await effect('');
    await expect(tryBoth).toBeHidden();
    assert.deepEqual(await dreamvision.evaluate(() => cycleParticleHashes()), cycleBefore);
    await dreamvision.locator('#canvas-settings > summary').click();
    await dreamvision.getByRole('button', { name: 'Resume' }).click();
    await expect(dreamvision.locator('#frame')).toHaveText(/\d+ fps/, { timeout: 30000 });
    assert.deepEqual(errors, []);
    console.log(`Inline gravity previews and unchanged Cycle particle buffers: ${origin}`);
  } finally {
    await dreamvision.close();
  }
  for (const route of ['/fawn-heavy-particles.html', '/fawn-image-lab.html']) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 404, `Repository-only demo must not be hosted: ${route}`);
    console.log(`Repository-only demo excluded: ${origin}${route}`);
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
