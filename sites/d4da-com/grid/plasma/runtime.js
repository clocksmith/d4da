export const GRID_PLASMA_PROFILE_ID = 'grid.v0';

export const GRID_STAGE_SLOT_MAP = Object.freeze({
  intent_packet: 'context.perceive',
  scene_intent_contract: 'intent.project',
  world_plan: 'semantic.decompose',
  concept_graph: 'semantic.decompose',
  event_graph: 'semantic.decompose',
  primitive_priors: 'candidate.select',
  scene_composition_graph: 'graph.compose',
  style_controls: 'style.condition',
  scene_spec: 'target.materialize',
  scene_validation: 'target.validate',
  renderer_application: 'target.render',
});

export function plasmaStageForGridStage(stageId) {
  return GRID_STAGE_SLOT_MAP[String(stageId || '').trim()] || null;
}

export async function loadPlasmaModule() {
  if (isNodeRuntime()) return import('@deco/plasma');
  return import(resolvePlasmaModuleUrl());
}

export async function resolveGridPlasmaProfile() {
  const plasma = await loadPlasmaModule();
  return plasma.resolvePlasmaProfile(GRID_PLASMA_PROFILE_ID);
}

function resolvePlasmaModuleUrl() {
  return globalThis.__GRID_PLASMA_MODULE_URL || '/grid/vendor/plasma/src/index.js';
}

function isNodeRuntime() {
  return typeof globalThis.process === 'object'
    && typeof globalThis.process?.versions?.node === 'string';
}
