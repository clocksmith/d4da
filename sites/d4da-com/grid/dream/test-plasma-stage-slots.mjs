#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  plasmaStageForGridStage,
} from '../plasma/runtime.js';
import {
  GRID_PLASMA_PROFILE_ID,
  resolveGridPlasmaProfile,
} from '../plasma/profile.js';
import { createGridContextualArtifact } from '../plasma/artifacts.js';
import { DreamRuntime } from './runtime.js';

assert.equal(GRID_PLASMA_PROFILE_ID, 'grid.v0');
assert.equal(plasmaStageForGridStage('world_plan'), 'semantic.decompose');
assert.equal(plasmaStageForGridStage('scene_spec'), 'target.materialize');
assert.equal(plasmaStageForGridStage('scene_validation'), 'target.validate');
assert.equal(plasmaStageForGridStage('renderer_application'), 'target.render');

const profile = await resolveGridPlasmaProfile();
assert.equal(profile.profileId, 'grid.v0');
assert.ok(profile.requiredCapabilities.includes('intent.map'));
assert.ok(profile.requiredCapabilities.includes('scene.webgpu_render'));

const artifact = await createGridContextualArtifact(
  { version: 1, objects: [{ kind: 'cabin' }], relations: [] },
  { stageId: 'world_plan', createdAt: '2026-05-10T00:00:00.000Z' }
);
assert.equal(artifact.schemaVersion, 'artifact.v0');
assert.equal(artifact.artifactKind, 'json');
assert.equal(artifact.schemaRef, 'grid://schemas/world-plan.v0.json');
assert.equal(artifact.provenance.stageSlot, 'semantic.decompose');

const runtime = new DreamRuntime();
const result = await runtime.runIntent(
  { text: 'foggy castle with a drawbridge over a moat', attachments: [], seed: 7 },
  {}
);
assert.ok(result.spec);
assert.equal(result.plasma.profileId, 'grid.v0');
assert.equal(result.plasma.artifacts.scene_spec.artifactKind, 'render-spec');
assert.equal(result.plasma.artifacts.renderer_application.provenance.stageSlot, 'target.render');
assert.equal(result.plasma.stageTraces.some((row) => row.stageSlot === 'semantic.decompose'), true);
assert.equal(result.plasma.stageTraces.some((row) => row.stageSlot === 'target.render'), true);

console.log('grid plasma stage slots passed');
