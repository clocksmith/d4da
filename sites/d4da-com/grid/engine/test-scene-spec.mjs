import assert from 'node:assert/strict';
import { validateSpec, MAX_SCATTER_COUNT, MAX_SCATTER_INSTANCES } from '../dream/validate.js';

const baseSpec = {
  sky: { top: [0.4, 0.5, 0.9], bottom: [0.9, 0.8, 0.65] },
  light: { direction: [-0.5, -1, -0.4], color: [1, 0.98, 0.92], intensity: 1.2 },
  ground: { kind: 'plane', materialId: 'ground_mat' },
  materials: {
    ground_mat: { baseColor: [0.3, 0.45, 0.22], texture: 'grass' },
    stone_mat: { baseColor: [0.4, 0.4, 0.42], texture: 'rock' },
  },
  meshes: [{ kind: 'box', size: [1, 2, 3], materialId: 'stone_mat' }],
  scatters: [{
    shape: 'sphere',
    materialId: 'stone_mat',
    layout: { kind: 'random', count: 8, width: 10, depth: 10 },
  }],
};

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

{
  const decision = validateSpec({ sky: {}, light: {} });
  assert.equal(decision.kind, 'reject');
  assert.ok(decision.receipt.violations.some((v) => v.code === 'missing_ground'));
}

{
  const spec = clone(baseSpec);
  spec.scatters[0].layout.count = MAX_SCATTER_COUNT + 10;
  spec.scatters[0].instances = Array.from({ length: MAX_SCATTER_INSTANCES + 10 }, () => ({ position: [0, 0, 0] }));
  const decision = validateSpec(spec);
  assert.equal(decision.kind, 'accept');
  assert.equal(decision.spec.scatters[0].layout.count, MAX_SCATTER_COUNT);
  assert.equal(decision.spec.scatters[0].instances.length, MAX_SCATTER_INSTANCES);
  assert.ok(decision.receipt.violations.some((v) => v.code === 'scatter_count_clamped'));
  assert.ok(decision.receipt.violations.some((v) => v.code === 'explicit_instances_clamped'));
}

{
  const spec = clone(baseSpec);
  spec.meshes[0].materialId = 'missing_mat';
  const decision = validateSpec(spec);
  assert.equal(decision.kind, 'reject');
  assert.ok(decision.receipt.violations.some((v) => v.code === 'unknown_material_ref'));
}

{
  const spec = clone(baseSpec);
  spec.materials.stone_mat.texture = 'missing_texture';
  const decision = validateSpec(spec);
  assert.equal(decision.kind, 'reject');
  assert.ok(decision.receipt.violations.some((v) => v.code === 'unknown_texture_ref'));
}

{
  const spec = clone(baseSpec);
  spec.render = { exposure: 2.5, tonemap: 'agx', debugView: 'scene-color' };
  const decision = validateSpec(spec);
  assert.equal(decision.kind, 'accept');
  assert.equal(decision.spec.render.exposure, 2.5);
  assert.equal(decision.spec.render.tonemap, 'agx');
  assert.equal(decision.spec.render.debugView, 'scene-color');
}

console.log('scene-spec validation checks passed');
