import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../sites/d4da-com/js/simulatte-world-runtime.js', import.meta.url), 'utf8');
function scene(reduced = false) {
  const context = vm.createContext({
    state: { x: 0, z: 0, vx: 0, vz: 0, phase: 'field', rotation: 0.6, pitch: 0.04, cameraRoll: 0, wormhole: null },
    anchors: { a: { id: 'a', point: { x: 0, z: -7 } }, b: { id: 'b', point: { x: 6, z: 3 } } },
    worldProjection: { xScale: 210, yScale: 210, cameraScale: 1, ySlopeScale: 64, xOffset: 10, yOffset: 0.56 },
    navigationCaptureBlocked: new Set(),
    reducedMotion: { matches: reduced }, performance: { now: () => 100 },
    endRotation() {}, fieldHeightStatic: () => -5,
    dynamics: { gravity: 9.81 }, energyGradient: () => ({ x: 0, z: 0 }),
    addSurfaceRipple() {},
    width: () => 1200, height: () => 800,
    clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
    clamp01: v => Math.min(1, Math.max(0, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothTerrainBlend: t => t * t * (3 - 2 * t),
  });
  vm.runInContext(
    source.slice(source.indexOf('function projectionBasis('), source.indexOf('function projectMarbleScreenTerms(')) +
    source.slice(source.indexOf('function toScreen('), source.indexOf('function toScreen(') + source.slice(source.indexOf('function toScreen(')).indexOf('\n}') + 2) +
    source.slice(source.indexOf('function startWormhole('), source.indexOf('function stepPhysics(')) +
    source.slice(source.indexOf('function launchMarbleForTransition('), source.indexOf('function setAtmosphere(')), context);
  return context;
}
const point = c => c.projectScreenTerms(2, 3, 1, c.state.rotation, c.state.pitch, 1, 64);

test('1500 ms camera passage exits inverted, and the next passage restores orientation', () => {
  const c = scene();
  const initial = point(c), projection = { ...c.worldProjection };
  c.startWormhole(c.anchors.a);
  assert.equal(c.state.wormhole.durationMs, 1500);
  c.updateWormhole(100 + 300);
  assert.ok(c.state.wormhole.camera.distance < 48);
  assert.ok(c.state.wormhole.camera.target.z < 0);
  c.updateWormhole(100 + 600);
  assert.ok(Math.abs(c.state.wormhole.camera.elevation - Math.PI / 2) < 1e-10);
  c.updateWormhole(100 + 1499);
  assert.equal(c.state.phase, 'wormhole');
  c.updateWormhole(100 + 1500);
  assert.equal(c.state.phase, 'field');
  assert.ok(c.state.wormholeReadyAt <= c.performance.now());
  assert.equal(c.state.cameraRoll, Math.PI);
  assert.ok(c.state.transitionLaunch);
  c.stepTransitionLaunch(0.12);
  assert.ok(c.state.x * c.state.vx + c.state.z * c.state.vz < 0);
  assert.ok(c.state.resetDrop.velocity > 0);
  assert.equal(c.state.x, c.anchors.b.point.x);
  assert.equal(c.state.z, c.anchors.b.point.z);
  assert.ok(c.navigationCaptureBlocked.has(c.anchors.b.id));
  assert.deepEqual({ ...c.worldProjection }, projection);
  const inverted = point(c);
  assert.ok(Math.abs(inverted.x + initial.x) < 1e-9);
  assert.ok(Math.abs(inverted.y + initial.y) < 1e-9);
  assert.equal(inverted.scale, initial.scale);
  c.performance.now = () => 1600;
  c.startWormhole(c.anchors.b);
  c.updateWormhole(3100);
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

test('time bending stays forward and bounded, then restores the exact camera', () => {
  const c = scene();
  const projection = { ...c.worldProjection }, rotation = c.state.rotation, pitch = c.state.pitch;
  c.startWormhole(c.anchors.a);
  let previousTime = -1;
  for (let elapsed = 0; elapsed < 1500; elapsed += 20) {
    c.updateWormhole(100 + elapsed);
    const { camera, visual } = c.state.wormhole;
    assert.ok(visual.warpedTime > previousTime && visual.warpedTime >= 0 && visual.warpedTime <= 1);
    assert.ok(camera.distance >= 1.5 && camera.distance <= 48);
    assert.ok([visual.x, visual.y, visual.turn, camera.elevation, c.state.cameraRoll].every(Number.isFinite));
    previousTime = visual.warpedTime;
  }
  c.updateWormhole(1600);
  assert.equal(c.state.wormhole, null);
  assert.equal(c.state.rotation, rotation);
  assert.equal(c.state.pitch, pitch);
  assert.deepEqual({ ...c.worldProjection }, projection);
});

test('enabling reduced motion during a passage ends the effect immediately', () => {
  const c = scene();
  c.startWormhole(c.anchors.a);
  c.updateWormhole(400);
  c.reducedMotion.matches = true;
  c.updateWormhole(401);
  assert.equal(c.state.wormhole, null);
  assert.equal(c.state.phase, 'field');
  assert.equal(c.state.resetDrop, null);
  assert.equal(c.state.cameraRoll, Math.PI);
});


test('transition launch follows gravity, lands and retains rolling momentum', () => {
  const c = scene();
  c.state.x = 6; c.state.z = 3;
  c.launchMarbleForTransition();
  c.stepTransitionLaunch(0.12);
  const { height, velocity } = c.state.resetDrop;
  assert.ok(velocity > 0);
  const vx = c.state.vx, vz = c.state.vz;
  assert.ok(Math.hypot(vx, vz) > 0);
  c.stepResetDrop(0.25);
  assert.ok(Math.abs(c.state.resetDrop.height - (height + velocity * 0.25 - 0.5 * 9.81 * 0.25 ** 2)) < 1e-10);
  assert.equal(c.state.x, 6 + vx * 0.25);
  assert.equal(c.state.z, 3 + vz * 0.25);
  for (let i = 0; i < 600 && c.state.resetDrop; i++) c.stepResetDrop(1 / 120);
  assert.equal(c.state.resetDrop, null);
  assert.equal(c.state.vx, vx);
  assert.equal(c.state.vz, vz);
});

test('transition launch respects pause and reduced motion', () => {
  for (const reduced of [false, true]) {
    const c = scene(reduced);
    c.state.paused = !reduced;
    c.launchMarbleForTransition();
    c.stepTransitionLaunch(0.12);
    assert.equal(c.state.resetDrop, undefined);
    assert.equal(c.state.vx, 0);
    assert.equal(c.state.vz, 0);
  }
});

test('launches from either board orientation return toward the center', () => {
  for (const roll of [0, Math.PI]) {
    for (const [x, z] of [[0, -7], [6, 3], [-6, 3], [12, -10]]) {
      const c = scene();
      c.state.cameraRoll = roll;
      c.state.x = x; c.state.z = z;
      c.worldProjection.cameraScale = 0.16;
      c.launchMarbleForTransition();
      c.stepTransitionLaunch(0.12);
      assert.ok(x * c.state.vx + z * c.state.vz < 0, `launch must point inward at roll ${roll}, ${x},${z}`);
      for (let i = 0; i < 600 && c.state.resetDrop?.bounces === 0; i++) c.stepResetDrop(1 / 120);
      assert.ok(Math.hypot(c.state.x, c.state.z) < 0.1, `landing must reach the center at roll ${roll}, ${x},${z}`);
    }
  }
});


test('terrain rising into an ascending marble does not cancel its launch', () => {
  const c = scene();
  c.state.x = 6; c.state.z = 3;
  c.launchMarbleForTransition();
  c.stepTransitionLaunch(0.12);
  c.fieldHeightStatic = () => -4;
  c.stepResetDrop(1 / 120);
  assert.ok(c.state.resetDrop);
  assert.ok(c.state.resetDrop.velocity > 0);
  assert.equal(c.state.resetDrop.height, -4);
});


test('every launch shakes before takeoff, then halves the previous maximum lift', () => {
  for (const ridge of [0, 4]) {
    const c = scene();
    c.state.x = 6; c.state.z = 3;
    c.fieldHeightStatic = (x, z) => -5 + (Math.abs(x - 3) < 0.1 ? ridge : 0);
    c.launchMarbleForTransition();
    assert.equal(c.state.resetDrop, undefined);
    c.stepTransitionLaunch(0.025);
    assert.ok(Math.hypot(...Object.values(c.transitionJitterOffset())) > 0.01);
    assert.equal(c.state.resetDrop, undefined);
    assert.equal(c.state.x, 6);
    assert.equal(c.state.z, 3);
    c.stepTransitionLaunch(0.095);
    assert.equal(c.state.transitionLaunch, null);
    assert.equal(c.transitionJitterOffset().x, 0);
    const oldSquaredTime = Math.max((40 / 3) / 9.81, 2 * (ridge + 0.5 / 3) / (9.81 * 0.25));
    const previousLift = 9.81 * oldSquaredTime / 8;
    assert.ok(Math.abs(c.state.resetDrop.velocity ** 2 / (2 * 9.81) - previousLift / 2) < 1e-10);
  }
});

test('pending shake freezes on pause, cancels for reduced motion and navigation', () => {
  for (const change of ['pause', 'reduce', 'navigate']) {
    const c = scene();
    c.launchMarbleForTransition();
    if (change === 'pause') c.state.paused = true;
    if (change === 'reduce') c.reducedMotion.matches = true;
    if (change === 'navigate') c.state.phase = 'drop';
    c.stepTransitionLaunch(0.2);
    assert.equal(c.state.resetDrop, undefined);
    if (change === 'pause') assert.equal(c.state.transitionLaunch.elapsed, 0);
    else assert.equal(c.state.transitionLaunch, null);
  }
});
