export const WORLD_PLAN_STAGES_VERSION = 'grid.world-plan-stages.v1';

export const WORLD_PLAN_STAGE_ORDER = Object.freeze([
  'lexical_evidence',
  'semantic_classification',
  'object_resolution',
  'relation_resolution',
  'spatial_constraint_solve',
  'concept_graph',
  'event_graph',
  'fidelity',
]);

export function createWorldPlanStageRecorder() {
  const stages = [];
  return {
    record(stage, data = {}) {
      if (!WORLD_PLAN_STAGE_ORDER.includes(stage)) throw new Error(`Unknown world plan stage: ${stage}`);
      stages.push(validateWorldPlanStage({
        version: 1,
        stageVersion: WORLD_PLAN_STAGES_VERSION,
        stage,
        ...sanitizeStageData(data),
      }));
    },
    list() {
      return stages.slice();
    },
  };
}

export function validateWorldPlanStage(stage) {
  if (!stage || typeof stage !== 'object') throw new Error('World plan stage must be an object.');
  if (stage.stageVersion !== WORLD_PLAN_STAGES_VERSION) throw new Error(`World plan stage version must be ${WORLD_PLAN_STAGES_VERSION}.`);
  if (!WORLD_PLAN_STAGE_ORDER.includes(stage.stage)) throw new Error(`Invalid world plan stage: ${stage.stage}`);
  if (!Number.isFinite(stage.objectCount)) stage.objectCount = 0;
  if (!Number.isFinite(stage.relationCount)) stage.relationCount = 0;
  if (!Number.isFinite(stage.componentCount)) stage.componentCount = 0;
  if (!Array.isArray(stage.notes)) stage.notes = [];
  return stage;
}

export function summarizeWorldPlanTrace(stages = []) {
  return {
    version: 1,
    stageVersion: WORLD_PLAN_STAGES_VERSION,
    order: WORLD_PLAN_STAGE_ORDER,
    stages: stages.map((stage) => ({
      stage: stage.stage,
      objectCount: stage.objectCount,
      relationCount: stage.relationCount,
      componentCount: stage.componentCount,
      notes: stage.notes || [],
    })),
  };
}

function sanitizeStageData(data) {
  return {
    objectCount: Number(data.objectCount || 0),
    relationCount: Number(data.relationCount || 0),
    componentCount: Number(data.componentCount || 0),
    conceptCount: Number(data.conceptCount || 0),
    eventCount: Number(data.eventCount || 0),
    notes: Array.isArray(data.notes) ? data.notes.map((n) => String(n).slice(0, 120)).slice(0, 12) : [],
    summary: data.summary || null,
  };
}
