import { loadPlasmaModule, plasmaStageForGridStage } from './runtime.js';

const GRID_SCHEMA_REFS = Object.freeze({
  intent_packet: 'grid://schemas/intent-packet.v0.json',
  scene_intent_contract: 'grid://schemas/scene-intent-contract.v0.json',
  world_plan: 'grid://schemas/world-plan.v0.json',
  concept_graph: 'grid://schemas/scene-concept-graph.v0.json',
  event_graph: 'grid://schemas/event-graph.v0.json',
  primitive_priors: 'grid://schemas/primitive-priors.v0.json',
  scene_composition_graph: 'grid://schemas/scene-composition-graph.v0.json',
  style_controls: 'grid://schemas/scene-style-controls.v0.json',
  scene_spec: 'grid://schemas/scene-spec.v0.json',
  scene_validation: 'grid://schemas/scene-validation-receipt.v0.json',
  renderer_application: 'grid://schemas/renderer-application.v0.json',
});

export async function createGridContextualArtifact(value, options = {}) {
  const stageId = String(options.stageId || options.role || '').trim();
  const stageSlot = options.stageSlot || plasmaStageForGridStage(stageId);
  if (!stageSlot) throw new Error(`Unknown Grid Plasma stage: ${stageId || '<empty>'}`);
  const plasma = await loadPlasmaModule();
  return plasma.createContextualArtifact(value, {
    artifactKind: options.artifactKind || inferGridArtifactKind(stageId),
    schemaRef: options.schemaRef || GRID_SCHEMA_REFS[stageId] || `grid://schemas/${stageId}.json`,
    role: options.role || stageId,
    stageSlot,
    source: 'grid',
    createdAt: options.createdAt,
    provenance: options.provenance,
    metadata: options.metadata,
  });
}

export async function createGridStageBoundaryTrace({
  stageId,
  stageSlot = null,
  stageLabel = '',
  implementationRef = '',
  inputArtifacts = [],
  outputArtifacts = [],
  outputArtifact = null,
  decision = 'accept',
  reasons = [],
  createdAt = '',
  metadata = null,
} = {}) {
  const resolvedSlot = stageSlot || plasmaStageForGridStage(stageId);
  if (!resolvedSlot) throw new Error(`Unknown Grid Plasma stage: ${stageId || '<empty>'}`);
  const plasma = await loadPlasmaModule();
  return plasma.createStageBoundaryTrace({
    stageSlot: resolvedSlot,
    stageId: stageLabel || `grid.${stageId}`,
    implementationRef,
    inputArtifacts,
    outputArtifacts,
    outputArtifact,
    decision,
    reasons,
    createdAt,
    metadata: {
      product: 'grid',
      ...(metadata && typeof metadata === 'object' ? metadata : {}),
    },
  });
}

function inferGridArtifactKind(stageId) {
  if (stageId === 'scene_spec') return 'render-spec';
  if (stageId === 'concept_graph' || stageId === 'event_graph' || stageId === 'scene_composition_graph') return 'graph';
  return 'json';
}
