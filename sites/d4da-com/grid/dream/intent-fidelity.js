export const INTENT_FIDELITY_VERSION = 'grid.intent-fidelity.v1';

const MIN_DETERMINISTIC_RATIO = 0.72;
const MIN_COVERED_RATIO = 0.86;

export function scoreIntentFidelity({
  intentText = '',
  worldPlan = null,
  spec = null,
  nodes = [],
} = {}) {
  const reasons = [];
  const checks = [];
  let score = 100;

  const coverage = worldPlan?.coverage || null;
  if (coverage) {
    if (coverage.deterministicRatio < MIN_DETERMINISTIC_RATIO) {
      const penalty = Math.ceil((MIN_DETERMINISTIC_RATIO - coverage.deterministicRatio) * 28);
      score -= penalty;
      reasons.push(`low deterministic coverage: ${coverage.deterministicRatio}`);
      checks.push(check('deterministic-coverage', false, penalty));
    } else {
      checks.push(check('deterministic-coverage', true, 0));
    }
    if (coverage.coveredRatio < MIN_COVERED_RATIO) {
      const penalty = Math.ceil((MIN_COVERED_RATIO - coverage.coveredRatio) * 22);
      score -= penalty;
      reasons.push(`low total coverage: ${coverage.coveredRatio}`);
      checks.push(check('total-coverage', false, penalty));
    } else {
      checks.push(check('total-coverage', true, 0));
    }
    const importantResiduals = (coverage.residualTerms || []).filter((t) => !isLowImpactResidual(t));
    if (importantResiduals.length) {
      const penalty = Math.min(18, importantResiduals.length * 4);
      score -= penalty;
      reasons.push(`residual intent terms: ${importantResiduals.slice(0, 6).join(', ')}`);
      checks.push(check('residual-terms', false, penalty));
    } else {
      checks.push(check('residual-terms', true, 0));
    }
  }

  const state = worldPlan?.intentState || null;
  const hasOpenObjects = (worldPlan?.objects || []).some((obj) => obj.sourceConcept?.startsWith('open_object'));
  for (const stage of ['domain', 'sceneFunction', 'spatialForm']) {
    const result = state?.[stage];
    if (!result) {
      score -= 6;
      reasons.push(`missing intent stage: ${stage}`);
      checks.push(check(`stage:${stage}`, false, 6));
      continue;
    }
    if ((result.confidence || 0) < 0.28 && worldPlan?.objects?.length && !hasOpenObjects) {
      score -= 3;
      reasons.push(`weak intent stage: ${stage}:${result.id}`);
      checks.push(check(`stage:${stage}`, false, 3));
    } else {
      checks.push(check(`stage:${stage}`, true, 0));
    }
  }

  const slotResult = checkTypedSlots(worldPlan);
  if (!slotResult.ok) {
    score -= slotResult.penalty;
    reasons.push(...slotResult.reasons);
  }
  checks.push(...slotResult.checks);

  const layoutResult = checkLayout(worldPlan);
  if (!layoutResult.ok) {
    score -= layoutResult.penalty;
    reasons.push(...layoutResult.reasons);
  }
  checks.push(...layoutResult.checks);

  const frameResult = checkCompositionFrames(worldPlan);
  if (!frameResult.ok) {
    score -= frameResult.penalty;
    reasons.push(...frameResult.reasons);
  }
  checks.push(...frameResult.checks);

  const visualSpecResult = checkVisualSpecification(worldPlan);
  if (!visualSpecResult.ok) {
    score -= visualSpecResult.penalty;
    reasons.push(...visualSpecResult.reasons);
  }
  checks.push(...visualSpecResult.checks);

  if (spec) {
    const renderResult = checkRenderedEvidence({ worldPlan, spec, nodes });
    if (!renderResult.ok) {
      score -= renderResult.penalty;
      reasons.push(...renderResult.reasons);
    }
    checks.push(...renderResult.checks);
  }

  return {
    version: 1,
    fidelityVersion: INTENT_FIDELITY_VERSION,
    score: Math.max(0, Math.round(score)),
    reasons,
    checks,
    residualFallbackNeeded: !!coverage?.residualFallback?.needed,
    summary: {
      deterministicRatio: coverage?.deterministicRatio ?? null,
      coveredRatio: coverage?.coveredRatio ?? null,
      residualTerms: coverage?.residualTerms || [],
      domain: state?.domain?.id || null,
      desire: state?.sceneFunction?.id || null,
      spatialForm: state?.spatialForm?.id || null,
      layoutMode: state?.compositionDirectives?.layoutMode || null,
      intentText,
    },
  };
}

function checkVisualSpecification(worldPlan) {
  const checks = [];
  const reasons = [];
  let penalty = 0;
  for (const obj of worldPlan?.objects || []) {
    const label = obj.kind || obj.label || 'object';
    const programParts = obj.primitiveProgram?.parts?.length || 0;
    const requiredParts = obj.conceptNode?.requiredParts?.length || 0;
    const coverage = obj.conceptNode?.capabilityCoverage;
    if (coverage && coverage.coveredRequiredRatio < 1) {
      const p = Math.ceil((1 - coverage.coveredRequiredRatio) * 10);
      penalty += p;
      reasons.push(`primitive coverage gap: ${label}`);
      checks.push(check(`primitive-coverage:${label}`, false, p));
    } else {
      checks.push(check(`primitive-coverage:${label}`, true, 0));
    }
    const isGenericOpenProp = obj.sourceConcept?.startsWith('open_object')
      && (obj.assembly === 'prop' || !obj.assembly)
      && !isTinySetDressing(obj);
    if (isGenericOpenProp && programParts < Math.max(3, requiredParts + 1)) {
      penalty += 7;
      reasons.push(`visually under-specified open noun: ${label}`);
      checks.push(check(`visual-specificity:${label}`, false, 7));
    } else {
      checks.push(check(`visual-specificity:${label}`, true, 0));
    }
    if ((obj.modifiers || []).length && !obj.conceptNode?.materialBiases?.length && !obj.color) {
      penalty += 3;
      reasons.push(`modifiers not reflected materially: ${label}`);
      checks.push(check(`material-modifiers:${label}`, false, 3));
    } else {
      checks.push(check(`material-modifiers:${label}`, true, 0));
    }
  }
  const graphSummary = worldPlan?.semanticLayers?.conceptGraph?.coverage;
  if (graphSummary?.requiredPartCount && graphSummary.groundedRequiredPartCount < graphSummary.requiredPartCount) {
    const p = Math.min(12, graphSummary.requiredPartCount - graphSummary.groundedRequiredPartCount);
    penalty += p;
    reasons.push('world concept graph has ungrounded required parts');
    checks.push(check('concept-graph-required-parts', false, p));
  } else {
    checks.push(check('concept-graph-required-parts', true, 0));
  }
  return { ok: penalty === 0, penalty: Math.min(28, penalty), reasons, checks };
}

function checkCompositionFrames(worldPlan) {
  const checks = [];
  const reasons = [];
  let penalty = 0;
  const objects = new Set((worldPlan?.objects || []).map((o) => o.kind));
  const relationKeys = new Set((worldPlan?.relations || []).map((r) => `${r.from}:${r.kind}:${r.to}`));
  for (const frame of worldPlan?.compositionFrames || []) {
    checks.push(check(`frame:${frame.id}`, true, 0));
    for (const slot of frame.slots || []) {
      if (!slot.required || objects.has(slot.kind)) {
        checks.push(check(`frame-slot:${frame.id}:${slot.kind}`, true, 0));
        continue;
      }
      penalty += 5;
      reasons.push(`composition frame slot missing: ${frame.id}:${slot.kind}`);
      checks.push(check(`frame-slot:${frame.id}:${slot.kind}`, false, 5));
    }
    for (const edge of frame.edges || []) {
      if (!edge.required) continue;
      const direct = relationKeys.has(`${edge.from}:${edge.kind}:${edge.to}`);
      const loose = (worldPlan?.relations || []).some((r) => r.kind === edge.kind && r.from === edge.from && r.to === edge.to);
      if (direct || loose) {
        checks.push(check(`frame-edge:${frame.id}:${edge.from}:${edge.kind}:${edge.to}`, true, 0));
        continue;
      }
      penalty += 4;
      reasons.push(`composition frame edge missing: ${frame.id}:${edge.from}:${edge.kind}:${edge.to}`);
      checks.push(check(`frame-edge:${frame.id}:${edge.from}:${edge.kind}:${edge.to}`, false, 4));
    }
  }
  return { ok: penalty === 0, penalty: Math.min(24, penalty), reasons, checks };
}

function checkTypedSlots(worldPlan) {
  const checks = [];
  const reasons = [];
  let penalty = 0;
  const slots = worldPlan?.intentState?.typedProgram?.slots || worldPlan?.intentState?.objectSlots || [];
  const objects = new Set((worldPlan?.objects || []).map((o) => o.kind));
  for (const slot of slots) {
    if (slot.materialize === false) continue;
    if (!slot.kind || objects.has(slot.kind)) {
      checks.push(check(`slot:${slot.kind || slot.slotId}`, true, 0));
      continue;
    }
    penalty += 5;
    reasons.push(`typed slot not materialized: ${slot.kind}`);
    checks.push(check(`slot:${slot.kind}`, false, 5));
  }
  return { ok: penalty === 0, penalty, reasons, checks };
}

function checkLayout(worldPlan) {
  const expected = worldPlan?.intentState?.compositionDirectives?.layoutMode || null;
  const actual = worldPlan?.directives?.layoutMode || null;
  if (!expected || expected === actual) return { ok: true, penalty: 0, reasons: [], checks: [check('layout-mode', true, 0)] };
  return {
    ok: false,
    penalty: 7,
    reasons: [`layout mode mismatch: ${actual} != ${expected}`],
    checks: [check('layout-mode', false, 7)],
  };
}

function checkRenderedEvidence({ worldPlan, spec, nodes }) {
  const reasons = [];
  const checks = [];
  let penalty = 0;
  const componentIds = new Set((nodes || []).map((n) => typeof n === 'string' ? n : n.componentId));
  const materialIds = new Set(Object.keys(spec?.materials || {}));
  const plannedComponentIds = (worldPlan?.components || []).map((c) => c.componentId).filter(Boolean);
  for (const id of plannedComponentIds) {
    if (componentIds.has(id)) {
      checks.push(check(`component:${id}`, true, 0));
      continue;
    }
    if (id === 'scene/world-objects' && (worldPlan?.objects || []).length) {
      checks.push(check(`component:${id}`, true, 0));
      continue;
    }
    penalty += 3;
    reasons.push(`planned component not rendered: ${id}`);
    checks.push(check(`component:${id}`, false, 3));
  }
  for (const obj of worldPlan?.objects || []) {
    const materialNeedle = materialNeedleForKind(obj.kind);
    if (!materialNeedle) continue;
    const matched = [...materialIds].some((id) => id.includes(materialNeedle));
    if (matched) {
      checks.push(check(`object-material:${obj.kind}`, true, 0));
    } else {
      penalty += 4;
      reasons.push(`object material missing: ${obj.kind}`);
      checks.push(check(`object-material:${obj.kind}`, false, 4));
    }
  }
  return { ok: penalty === 0, penalty: Math.min(20, penalty), reasons, checks };
}

function materialNeedleForKind(kind) {
  const map = {
    classroom: 'classroom',
    restaurant: 'restaurant',
    office: 'office',
    museum: 'museum',
    theater: 'theater',
    hospital: 'hospital',
    station: 'station',
    observatory: 'observatory',
    lab: 'lab',
    castle: 'castle',
    moat: 'moat',
    drawbridge: 'drawbridge',
    fountain: 'fountain',
    robot: 'robot',
    portal: 'portal',
    door: 'door',
    ship: 'ship',
    train: 'vehicle',
    vehicle: 'vehicle',
    machine: 'machine',
    table: 'table',
    chair: 'furniture',
    bed: 'bed',
    window: 'window',
    toy: 'toy',
  };
  return map[kind] || null;
}

function check(id, ok, penalty) {
  return { id, ok, penalty };
}

function isLowImpactResidual(term) {
  return new Set(['soft', 'quiet', 'warm', 'cold', 'rows']).has(term);
}

function isTinySetDressing(obj) {
  return ['mist', 'fog', 'spark', 'flower', 'stone', 'rock', 'grass', 'light'].includes(obj?.kind);
}
