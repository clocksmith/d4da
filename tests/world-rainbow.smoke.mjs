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
    response.setHeader('Content-Type', pathname.endsWith('.html') ? 'text/html' :
      pathname.endsWith('.css') ? 'text/css' : 'text/javascript');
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
        let frame;
        for (const timeSec of [0, 11]) {
          await new Promise(requestAnimationFrame);
          frame = { clearColor: [0, 0, 0], mesh: {
            vertexData: vertices, heightMin: -1, heightMax: 1, tint: [1, 1, 1],
            lineTint: [0, 0, 0], tintStrength: 0, paletteStrength: 0, paletteCount: 0,
            paletteColors: palette, roadBlend: 0, tileColorBlend: 1, gridOrigin: origin,
            gridStep, crystalBlend: 0, viewDirection: [0, 1, 0],
            glowCenter: [0, 0], glowStrength: 0, tileAlpha: 1, lineAlpha: 0, timeSec,
          } };
          renderer.draw(frame);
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
        const visibility = [];
        const captureCenter = () => {
          const copy = document.createElement('canvas');
          copy.width = copy.height = 512;
          const ctx = copy.getContext('2d');
          ctx.drawImage(canvas, 0, 0);
          return Array.from(ctx.getImageData(256, 256, 1, 1).data).slice(0, 3);
        };
        for (const alpha of [1, 0.35, 0.08]) {
          await new Promise(requestAnimationFrame);
          frame.mesh.tileAlpha = alpha;
          delete frame.marble;
          renderer.draw(frame);
          const background = captureCenter();
          frame.clearColor = [1, 1, 1];
          renderer.draw(frame);
          const throughWhite = captureCenter();
          frame.clearColor = [0, 0, 0];
          // Deliberately put the marble behind every terrain triangle in depth.
          frame.marble = { centerX: 256, centerY: 256, radius: 24, depth: 0.8,
            worldCenter: [4, -1, 4], worldRadius: 0.48, shadowOpacity: 0, opacity: 1,
            slopeX: 0, slopeZ: 0, orientation: [0, 0, 0, 1],
            cameraRight: [1, 0, 0], cameraUp: [0, 1, 0], cameraOut: [0, 0, 1] };
          renderer.draw(frame);
          visibility.push({ alpha, background, throughWhite, marble: captureCenter() });
        }
        output.push({ mode, capability: renderer.capability, frames, visibility });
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
  for (const { mode, capability, frames, visibility } of results.output) {
    assert.equal(capability, mode);
    assert.ok(JSON.stringify(frames[0]) === JSON.stringify(frames[1]), 'Tile colors must stay attached over time');
    const cells = frames[0];
    assert.equal(new Set(cells.flat().flat()).size, 8, 'Render exactly eight colors');
    for (let z = 0; z < cells.length; z++) for (let x = 0; x < cells[z].length; x++) {
      assert.equal(new Set(cells[z][x]).size, 1, 'Both triangles must form one solid-color tile');
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const neighbor = cells[z + dz]?.[x + dx];
        if (neighbor) assert.notEqual(cells[z][x][0], neighbor[0], 'Shared-edge neighbors must differ');
      }
      if (x + 1 < cells[z].length && z + 1 < cells.length)
        assert.equal(cells[z][x + 1][0], cells[z + 1][x][0], 'Rows and columns must advance through the same color order');
    }
    console.log(`${mode}: eight solid colors cycle across both axes, shared-edge neighbors differ, colors remain fixed`);
    for (const { alpha, background, marble } of visibility)
      assert.notDeepEqual(marble, background, `${mode}: terrain must not hide the marble at opacity ${alpha}`);
    const transmitted = visibility.map(({ background, throughWhite }) =>
      throughWhite.reduce((sum, value, i) => sum + Math.abs(value - background[i]), 0));
    assert.equal(transmitted[0], 0, `${mode}: Solid must fully block the background`);
    assert.ok(transmitted[1] > 100 && transmitted[2] > transmitted[1],
      `${mode}: glass must transmit the background progressively, rather than merely darken its color`);
    console.log(`${mode}: marble remains visible behind terrain in all three opacity modes`);
  }
  assert.deepEqual(results.output[0].frames, results.output[1].frames, 'Both APIs must render the same pattern');
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForFunction(() => window.SimulatteWorldRuntime?.isStarted());
  const controls = await page.evaluate(() => {
    const { state, setTileAlphaMode, updateMeshFrame } = SimulatteWorldRuntime.diagnostics;
    state.paused = true;
    return [1, 0.7, 0.3].map(value => {
      setTileAlphaMode(value);
      const frame = updateMeshFrame(performance.now());
      return { alpha: frame.mesh.tileAlpha, line: frame.mesh.lineTint,
        lineAlpha: frame.mesh.lineAlpha, background: frame.clearColor,
        canvasOpacity: getComputedStyle(canvas).opacity };
    });
  });
  controls.forEach((mode, index) => {
    assert.ok(Math.abs(mode.alpha - [1, 0.35, 0.08][index]) < 1e-8);
    assert.deepEqual(mode.background, controls[0].background);
    assert.equal(mode.canvasOpacity, '1');
    if (index) {
      assert.ok(mode.line.every((channel, i) => channel < controls[index - 1].line[i]));
      assert.ok(mode.lineAlpha > controls[index - 1].lineAlpha);
    }
  });
  assert.deepEqual(errors, []);
  console.log('Solid is opaque; Translucent/Ghost use 35%/8% surface coverage with stronger outlines; canvas/background stay unchanged');
  for (const preference of ['webgl', 'webgpu']) {
    await page.evaluate(preference => SimulatteWorldRuntime.setRendererPreference(preference), preference);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#render-stats-backend').textContent(), preference === 'webgpu' ? 'WebGPU' : 'WebGL2');
    assert.ok(Number(await page.locator('#render-stats-fps').textContent()) > 0);
    assert.ok(Number(await page.locator('#render-stats-work').textContent()) >= 0);
  }
  await page.locator('.advanced-controls summary').click();
  for (const context of ['rotated', 'wormhole', 'completed-wormhole']) {
    await page.evaluate(context => {
      const { state, ambientCamera, anchors, startWormhole, updateWormhole } = SimulatteWorldRuntime.diagnostics;
      state.cameraRoll = Math.PI;
      state.rotation = 2; state.pitch = 0.3;
      state.orbitRotationOffset = 1.4; state.orbitPitchOffset = 0.2;
      ambientCamera.resumeAt = performance.now() + 10000; ambientCamera.blend = 1;
      if (context !== 'rotated') {
        startWormhole(anchors.research);
        if (context === 'completed-wormhole') updateWormhole(state.wormhole.startedAt + 1500);
      }
    }, context);
    await page.locator('#reset-energy').click();
    const resetState = await page.evaluate(() => { const { state, getRoute } = SimulatteWorldRuntime.diagnostics; return ({
      roll: state.cameraRoll, pending: state.transitionLaunch, wormhole: state.wormhole,
      rotation: state.rotation, pitch: state.pitch,
      rotationOffset: state.orbitRotationOffset, pitchOffset: state.orbitPitchOffset,
      home: getRoute('home').mesh,
    }); });
    assert.equal(resetState.roll, 0);
    assert.equal(resetState.pending, null);
    assert.equal(resetState.wormhole, null);
    assert.equal(resetState.rotationOffset, 0);
    assert.equal(resetState.pitchOffset, 0);
    assert.equal(resetState.rotation, resetState.home.rotation);
    assert.equal(resetState.pitch, resetState.home.pitch);
  }
  const pill = page.locator('.about-pill');
  const before = await pill.boundingBox();
  await pill.hover();
  await page.waitForTimeout(400);
  const after = await pill.boundingBox();
  assert.ok(after.x < before.x - before.width * 0.9);
  assert.ok(Math.abs(after.x + after.width - before.x - before.width) < 1);
  assert.deepEqual(errors, []);
  console.log('Reset restores world orientation during and after wormholes; About expands left; live metrics follow both APIs');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
