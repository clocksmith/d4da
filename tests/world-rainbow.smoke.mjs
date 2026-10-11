import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const root = new URL('../sites/d4da-com/', import.meta.url);
const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname === '/') {
    response.setHeader('Content-Type', 'text/html');
    response.end('<script src="/js/d4da-route-config.js"></script>');
    return;
  }
  try {
    const target = new URL('.' + pathname, root);
    assert.ok(target.href.startsWith(root.href));
    response.setHeader('Content-Type', 'text/javascript');
    response.end(await readFile(target));
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const results = await page.evaluate(async () => {
    await import('/js/simulatte-world-backends.js');
    const factory = window.SimulatteWorldRendererFactory;
    const config = window.D4DARouteConfig;
    const output = [];
    // Exercise both APIs, desktop/touch grid spacing, wrapping, both triangles,
    // and a later animation clock using actual rendered pixels.
    for (const [mode, gridStep] of [['webgpu', 56 / 79], ['webgl', 56 / 55]]) {
      const size = 16, origin = -28, canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      document.body.append(canvas);
      const stride = factory.meshVertexStride;
      const vertices = new Float32Array((size + 1) ** 2 * stride), indices = [];
      for (let x = 0; x <= size; x++) for (let z = 0; z <= size; z++) {
        vertices.set([x / 8 - 1, z / 8 - 1, 0.5, 0, 0, 1,
          origin + x * gridStep, origin + z * gridStep, 0, 1, 0], (x * 17 + z) * stride);
        if (x < size && z < size) {
          const a = x * 17 + z, b = (x + 1) * 17 + z;
          indices.push(a, b, b + 1, a, b + 1, a + 1);
        }
      }
      const renderer = await factory.createSceneRenderer({ canvas,
        geometry: { vertexCapacity: vertices.length, triangleIndices: new Uint16Array(indices),
          lineIndices: new Uint16Array() }, preferredCapability: mode });
      try {
        const palette = new Float32Array(factory.paletteSize * 4);
        config.rainbowTilePalette.forEach((color, index) =>
          palette.set([...color, 1], (factory.tilePaletteOffset + index) * 4));
        const frames = [];
        for (const timeSec of [0, 11]) {
          await new Promise(requestAnimationFrame);
          renderer.draw({ clearColor: [0, 0, 0], mesh: {
            vertexData: vertices, heightMin: -1, heightMax: 1, tint: [1, 1, 1],
            lineTint: [0, 0, 0], tintStrength: 0, paletteStrength: 0, paletteCount: 0,
            paletteColors: palette, roadBlend: 0, tileColorBlend: 1, gridOrigin: origin,
            gridStep, glowCenter: [0, 0], glowStrength: 0, tileAlpha: 1, lineAlpha: 0, timeSec,
          } });
          // Snapshot in the rendering task, before the compositor discards the
          // non-preserved swapchain buffer on the next frame.
          const copy = document.createElement('canvas');
          copy.width = copy.height = 512;
          const ctx = copy.getContext('2d');
          ctx.drawImage(canvas, 0, 0);
          const cells = [];
          for (let z = 0; z < size; z++) {
            const row = [];
            for (let x = 0; x < size; x++) row.push([[8, 8], [24, 8], [8, 24], [24, 24]]
              .map(([dx, dz]) => Array.from(ctx.getImageData(x * 32 + dx,
                511 - (z * 32 + dz), 1, 1).data).slice(0, 3).join(',')));
            cells.push(row);
          }
          frames.push(cells);
        }
        output.push({ mode, capability: renderer.capability, frames });
      } finally { await renderer.dispose(); canvas.remove(); }
    }
    return { output, palette: config.rainbowTilePalette,
      coolPalette: config.atmospheres.find(atmosphere => atmosphere.name === 'Cool Road').palette };
  });
  assert.deepEqual(errors, []);
  assert.equal(results.palette.length, 8);
  assert.equal(new Set(results.palette.map(color => color.join(','))).size, 8);
  for (const [r, g, b] of results.coolPalette) {
    const high = Math.max(r, g, b), range = high - Math.min(r, g, b);
    const hue = ((high === r ? (g - b) / range : high === g ? (b - r) / range + 2 : (r - g) / range + 4) * 60 + 360) % 360;
    assert.ok(hue >= 150 && hue <= 280, `Cool Road contains a warm hue: ${hue}`);
  }
  for (const { mode, capability, frames } of results.output) {
    assert.equal(capability, mode);
    assert.ok(JSON.stringify(frames[0]) === JSON.stringify(frames[1]), 'Tile colors must stay attached over time');
    const cells = frames[0];
    assert.equal(new Set(cells.flat().flat()).size, 8, 'Render exactly eight colors');
    for (let z = 0; z < cells.length; z++) for (let x = 0; x < cells[z].length; x++) {
      assert.equal(new Set(cells[z][x]).size, 1, 'Both triangles must form one solid-color tile');
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const neighbor = cells[z + dz]?.[x + dx];
        if (neighbor) assert.notEqual(cells[z][x][0], neighbor[0], 'Edge/corner neighbors must differ');
      }
    }
    console.log(`${mode}: eight solid colors, all edge/corner neighbors differ, colors remain fixed`);
  }
  assert.deepEqual(results.output[0].frames, results.output[1].frames, 'Both APIs must render the same pattern');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
