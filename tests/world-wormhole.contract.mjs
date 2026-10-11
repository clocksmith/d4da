import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../sites/d4da-com/js/simulatte-world-core.js', import.meta.url), 'utf8');
function scene(reduced = false) {
  const context = vm.createContext({
    state: { rotation: 0.6, pitch: 0.04, cameraRoll: 0, wormhole: null },
    anchors: { a: { id: 'a', point: { x: 0, z: -7 } }, b: { id: 'b', point: { x: 6, z: 3 } } },
    worldProjection: { xScale: 210, yScale: 210, cameraScale: 1, ySlopeScale: 64, xOffset: 10, yOffset: 0.56 },
    navigationCaptureBlocked: new Set(),
    reducedMotion: { matches: reduced }, performance: { now: () => 100 },
    endRotation() {}, fieldHeightStatic: () => -5,
    width: () => 1200, height: () => 800,
    clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
    clamp01: v => Math.min(1, Math.max(0, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothTerrainBlend: t => t * t * (3 - 2 * t),
  });
  vm.runInContext(
    source.slice(source.indexOf('function projectionBasis('), source.indexOf('function projectMarbleScreenTerms(')) +
    source.slice(source.indexOf('function toScreen('), source.indexOf('function toScreen(') + source.slice(source.indexOf('function toScreen(')).indexOf('\n}') + 2) +
    source.slice(source.indexOf('function startWormhole('), source.indexOf('function stepResetDrop(')), context);
  return context;
}
const point = c => c.projectScreenTerms(2, 3, 1, c.state.rotation, c.state.pitch, 1, 64);

test('2400 ms camera passage exits inverted, and the next passage restores orientation', () => {
  const c = scene();
  const initial = point(c), projection = { ...c.worldProjection };
  c.startWormhole(c.anchors.a);
  assert.equal(c.state.wormhole.durationMs, 2400);
  c.updateWormhole(100 + 480);
  assert.ok(c.state.wormhole.camera.distance < 48);
  assert.ok(c.state.wormhole.camera.target.z < 0);
  c.updateWormhole(100 + 960);
  assert.ok(Math.abs(c.state.wormhole.camera.elevation - Math.PI / 2) < 1e-10);
  c.updateWormhole(100 + 2399);
  assert.equal(c.state.phase, 'wormhole');
  c.updateWormhole(100 + 2400);
  assert.equal(c.state.phase, 'field');
  assert.equal(c.state.cameraRoll, Math.PI);
  assert.equal(c.state.x, c.anchors.b.point.x);
  assert.equal(c.state.z, c.anchors.b.point.z);
  assert.ok(c.navigationCaptureBlocked.has(c.anchors.b.id));
  assert.deepEqual({ ...c.worldProjection }, projection);
  const inverted = point(c);
  assert.ok(Math.abs(inverted.x + initial.x) < 1e-9);
  assert.ok(Math.abs(inverted.y + initial.y) < 1e-9);
  assert.equal(inverted.scale, initial.scale);
  c.startWormhole(c.anchors.b);
  c.updateWormhole(2500);
  assert.equal(c.state.cameraRoll, 0);
  assert.deepEqual(point(c), initial);
});

test('reduced motion still alternates orientation and exits without animation', () => {
  const c = scene(true);
  c.startWormhole(c.anchors.a);
  assert.equal(c.state.wormhole, null);
  assert.equal(c.state.cameraRoll, Math.PI);
  assert.equal(c.state.resetDrop, null);
  c.startWormhole(c.anchors.b);
  assert.equal(c.state.cameraRoll, 0);
});
