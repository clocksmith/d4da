#!/usr/bin/env node
import { buildWorldPlan } from './intent-world.js';
import { clearIntentShapeCache } from './intent-shape-cache.js';

clearIntentShapeCache();

const CASES = [
  {
    id: 'coverage_performance_stage',
    intent: 'small theater stage with rows of seats and red curtains',
    minDeterministicRatio: 0.92,
    maxResidualTerms: 0,
    minFidelity: 98,
    typedIncludes: ['stage_front(', 'chair:furniture', 'theater:room_set'],
    cacheHit: false,
  },
  {
    id: 'shape_cache_indirect_performance',
    intent: 'place to perform with rows of seats and red curtains',
    minDeterministicRatio: 0.92,
    maxResidualTerms: 0,
    minFidelity: 98,
    typedIncludes: ['stage_front(', 'chair:furniture', 'theater:room_set'],
    cacheHit: true,
  },
  {
    id: 'coverage_learning_room',
    intent: 'place to learn with desks and a chalkboard',
    minDeterministicRatio: 0.9,
    maxResidualTerms: 0,
    minFidelity: 98,
    typedIncludes: ['grid_room(', 'classroom:room_set', 'table:furniture', 'chair:furniture'],
  },
  {
    id: 'coverage_defensive_castle_relations',
    intent: 'castle with a moat and drawbridge on a hill',
    minDeterministicRatio: 0.95,
    maxResidualTerms: 0,
    minFidelity: 98,
    typedIncludes: ['landmark_high(', 'castle:fortified', 'moat:water_ring', 'drawbridge:bridge'],
    frameIds: ['defended_landmark'],
    relationAnchors: [
      ['moat', 'around:castle'],
      ['drawbridge', 'front:castle'],
    ],
  },
  {
    id: 'coverage_bedroom_objects',
    intent: "child's bedroom with bed by the window and toys",
    minDeterministicRatio: 0.95,
    maxResidualTerms: 0,
    minFidelity: 98,
    typedIncludes: ['room_shell(', 'bed:furniture', 'window:wall_feature', 'toy:toy'],
    frameIds: ['lived_in_bedroom'],
    relationAnchors: [
      ['bed', 'beside:window'],
    ],
  },
  {
    id: 'coverage_market_around_fountain',
    intent: 'market around a fountain at night',
    minDeterministicRatio: 0.95,
    maxResidualTerms: 0,
    minFidelity: 98,
    typedIncludes: ['plaza_cluster(', 'market:market', 'fountain:fountain'],
    frameIds: ['market_plaza'],
    relationAnchors: [
      ['market', 'around:fountain'],
    ],
  },
  {
    id: 'open_unknown_terms',
    intent: 'biomechanical zork altar in a mist chamber',
    minDeterministicRatio: 0.95,
    maxResidualTerms: 0,
    minFidelity: 90,
    objectKinds: ['table', 'zork', 'chamber'],
    fallbackNeeded: true,
  },
  {
    id: 'contract_action_style_slots',
    intent: 'Studio Ghibli dragon chasing a robot while lightning strikes',
    minDeterministicRatio: 0.86,
    maxResidualTerms: 0,
    minFidelity: 92,
    objectKinds: ['creature', 'robot'],
    contractActions: ['pursuit', 'lightning_strike'],
    contractStyles: ['studio_ghibli'],
    modelSlotKinds: ['proper_noun_grounding'],
    relationAnchors: [
      ['creature', 'near:robot'],
    ],
    fallbackNeeded: true,
  },
  {
    id: 'doppler_hint_composition',
    intent: 'silver zeppelin above a glass hangar',
    dopplerHints: {
      source: 'doppler',
      biome: 'city',
      time: 'night',
      objects: [
        { kind: 'zeppelin', assembly: 'vehicle', phrase: 'silver zeppelin', modifiers: ['floating'], confidence: 0.8 },
        { kind: 'hangar', assembly: 'terminal', phrase: 'glass hangar', confidence: 0.8 },
      ],
      relations: [{ kind: 'above', from: 'zeppelin', to: 'hangar' }],
      components: ['scene/world-objects'],
      features: ['hasNeon'],
      moods: ['futuristic'],
      confidence: 0.8,
    },
    objectKinds: ['zeppelin', 'hangar'],
    relationAnchors: [
      ['zeppelin', 'above:hangar'],
    ],
    minDeterministicRatio: 0.9,
    minFidelity: 92,
  },
  {
    id: 'courtroom_civic_not_restaurant',
    intent: 'a courtroom with judge bench and flags',
    biome: 'room',
    sceneFunction: 'justice',
    objectKinds: ['courtroom', 'judge', 'table', 'chair'],
    forbiddenObjectKinds: ['restaurant'],
    typedIncludes: ['room-shell<courtroom:room_set>', 'room-prop<table:furniture>'],
    minDeterministicRatio: 0.86,
    minFidelity: 90,
  },
  {
    id: 'sports_stadium_not_theater',
    intent: 'a soccer stadium full of seats under floodlights',
    biome: 'city',
    sceneFunction: 'sports',
    objectKinds: ['stadium', 'floodlight'],
    forbiddenObjectKinds: ['theater'],
    typedIncludes: ['landmark<stadium:urban_block>', 'prop<floodlight:machine>'],
    minDeterministicRatio: 0.86,
    minFidelity: 90,
  },
  {
    id: 'action_weather_words_not_props',
    intent: 'a dragon chasing a bus through a rainy city',
    biome: 'city',
    objectKinds: ['creature', 'vehicle'],
    forbiddenObjectKinds: ['rainy', 'chasing'],
    maxResidualTerms: 0,
    minFidelity: 90,
  },
  {
    id: 'open_zeppelin_above_hangar',
    intent: 'silver zeppelin above a glass hangar',
    biome: 'city',
    objectKinds: ['zeppelin', 'airport'],
    relationAnchors: [
      ['zeppelin', 'above:airport'],
    ],
    minFidelity: 90,
  },
];

let failed = 0;

for (const c of CASES) {
  const plan = buildWorldPlan(c.intent, { dopplerHints: c.dopplerHints || null });
  const failures = [];
  const coverage = plan.coverage || {};
  const fidelity = plan.intentFidelity || {};
  const signature = plan.intentState?.typedProgram?.signature || '';

  if (c.biome != null && plan.biome !== c.biome) failures.push(`biome ${plan.biome} != ${c.biome}`);
  if (c.sceneFunction != null && plan.intentState?.sceneFunction?.id !== c.sceneFunction) {
    failures.push(`sceneFunction ${plan.intentState?.sceneFunction?.id} != ${c.sceneFunction}`);
  }
  if (c.minDeterministicRatio != null && coverage.deterministicRatio < c.minDeterministicRatio) {
    failures.push(`deterministicRatio ${coverage.deterministicRatio} < ${c.minDeterministicRatio}`);
  }
  if (c.maxDeterministicRatio != null && coverage.deterministicRatio > c.maxDeterministicRatio) {
    failures.push(`deterministicRatio ${coverage.deterministicRatio} > ${c.maxDeterministicRatio}`);
  }
  if (c.maxResidualTerms != null && (coverage.residualTerms || []).length > c.maxResidualTerms) {
    failures.push(`residualTerms ${(coverage.residualTerms || []).join(', ')}`);
  }
  for (const term of c.residualTerms || []) {
    if (!(coverage.residualTerms || []).includes(term)) failures.push(`missing residual ${term}`);
  }
  if (c.minFidelity != null && fidelity.score < c.minFidelity) failures.push(`fidelity ${fidelity.score} < ${c.minFidelity}`);
  if (c.maxFidelity != null && fidelity.score > c.maxFidelity) failures.push(`fidelity ${fidelity.score} > ${c.maxFidelity}`);
  if (c.fallbackNeeded != null && !!coverage.residualFallback?.needed !== c.fallbackNeeded) {
    failures.push(`fallbackNeeded ${!!coverage.residualFallback?.needed} != ${c.fallbackNeeded}`);
  }
  if (c.cacheHit != null && !!plan.shapeCache?.cacheHit !== c.cacheHit) {
    failures.push(`cacheHit ${!!plan.shapeCache?.cacheHit} != ${c.cacheHit}`);
  }
  for (const needle of c.typedIncludes || []) {
    if (!signature.includes(needle)) failures.push(`typed signature missing ${needle}: ${signature}`);
  }
  const frameIds = new Set((plan.compositionFrames || []).map((f) => f.id));
  for (const frameId of c.frameIds || []) {
    if (!frameIds.has(frameId)) failures.push(`missing composition frame ${frameId}`);
  }
  const objectKinds = new Set((plan.objects || []).map((o) => o.kind));
  for (const kind of c.objectKinds || []) {
    if (!objectKinds.has(kind)) failures.push(`missing object kind ${kind}: ${[...objectKinds].join(', ')}`);
  }
  for (const kind of c.forbiddenObjectKinds || []) {
    if (objectKinds.has(kind)) failures.push(`forbidden object kind ${kind}: ${[...objectKinds].join(', ')}`);
  }
  const actionIds = new Set((plan.intentContract?.actionFrames || []).map((a) => a.id));
  for (const id of c.contractActions || []) {
    if (!actionIds.has(id)) failures.push(`missing contract action ${id}`);
  }
  const styleIds = new Set([
    ...(plan.intentContract?.styles || []).map((s) => s.id),
    ...(plan.intentContract?.metaphors || []).map((m) => m.id),
  ]);
  for (const id of c.contractStyles || []) {
    if (!styleIds.has(id)) failures.push(`missing contract style ${id}`);
  }
  const modelSlotKinds = new Set((plan.intentContract?.modelSlots || []).map((s) => s.kind));
  for (const kind of c.modelSlotKinds || []) {
    if (!modelSlotKinds.has(kind)) failures.push(`missing model slot ${kind}`);
  }
  for (const [kind, anchor] of c.relationAnchors || []) {
    const obj = (plan.objects || []).find((o) => o.kind === kind);
    if (!obj) failures.push(`missing relation object ${kind}`);
    else if (!String(obj.layout?.anchor || '').includes(anchor)) failures.push(`object ${kind} anchor ${obj.layout?.anchor} missing ${anchor}`);
  }

  report(c.id, failures);
}

function report(id, failures) {
  if (failures.length) {
    failed++;
    console.log(`FAIL  ${id}`);
    for (const failure of failures) console.log(`      - ${failure}`);
  } else {
    console.log(`PASS  ${id}`);
  }
}

console.log('---');
console.log(`${CASES.length - failed}/${CASES.length} intent coverage checks passed`);
process.exit(failed ? 1 : 0);
