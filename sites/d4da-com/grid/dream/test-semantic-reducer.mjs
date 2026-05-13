#!/usr/bin/env node
import { buildWorldPlan, WORLD_CONCEPTS } from './intent-world.js';
import { rankSemanticConcepts } from './semantic-ranker.js';
import { reduceIntentGraph } from './semantic-graph-reducer.js';

const CASES = [
  {
    id: 'reduction_fortified_residence',
    intent: 'imperial residence with towers and a courtyard',
    reductionId: 'fortified_residence',
    biome: 'mountain',
    objectKinds: ['castle'],
    minCoverage: 0.75,
  },
  {
    id: 'reduction_airlock_corridor',
    intent: 'airlock hallway with blue warning lights',
    reductionId: 'sci_fi_corridor',
    biome: 'room',
    time: 'night',
    objectKinds: ['spaceship_corridor'],
    minCoverage: 0.5,
  },
  {
    id: 'reduction_indirect_kitchen',
    intent: 'place to cook with cabinets and a work surface',
    reductionId: 'kitchen_indirect',
    biome: 'room',
    objectKinds: ['kitchen', 'table', 'shelves'],
    minCoverage: 0.8,
  },
  {
    id: 'reduction_minimal_void',
    intent: 'white nothingness with one red door',
    reductionId: 'minimal_void',
    biome: 'void',
    time: 'overcast',
    objectKinds: ['door'],
    minCoverage: 0.75,
  },
  {
    id: 'reduction_market_street',
    intent: 'vendor booths and lanterns on a rainy street',
    reductionId: 'market_street',
    biome: 'city',
    time: 'overcast',
    objectKinds: ['market'],
    minCoverage: 0.75,
  },
  {
    id: 'reduction_rail_station',
    intent: 'rainy train station platform at night with benches and a clock',
    reductionId: 'rail_station',
    biome: 'city',
    time: 'night',
    objectKinds: ['station', 'train', 'chair'],
    minCoverage: 0.7,
  },
  {
    id: 'reduction_mountain_observatory',
    intent: 'observatory dome with telescope on a snowy ridge',
    reductionId: 'mountain_observatory',
    biome: 'snow',
    objectKinds: ['observatory'],
    minCoverage: 0.7,
  },
  {
    id: 'reduction_experiment_lab',
    intent: 'experiment room with glass tubes and a glowing reactor',
    reductionId: 'experiment_lab',
    biome: 'room',
    objectKinds: ['lab', 'machine'],
    minCoverage: 0.75,
  },
  {
    id: 'reduction_lunar_outpost',
    intent: 'lunar research outpost with airlocks and a rover under two moons',
    reductionId: 'lunar_outpost',
    biome: 'volcanic',
    time: 'night',
    objectKinds: ['research_base', 'vehicle', 'spacecraft'],
    minCoverage: 0.6,
  },
  {
    id: 'reduction_learning_room',
    intent: 'place to learn with desks and a chalkboard',
    reductionId: 'learning_room',
    biome: 'room',
    objectKinds: ['classroom', 'table', 'chair'],
    minCoverage: 0.7,
  },
  {
    id: 'reduction_dining_room_public',
    intent: 'small cafe with a counter and menu board',
    reductionId: 'dining_room_public',
    biome: 'room',
    objectKinds: ['restaurant', 'table', 'chair'],
    minCoverage: 0.65,
  },
  {
    id: 'reduction_work_room',
    intent: 'place to work with desks and monitors',
    reductionId: 'work_room',
    biome: 'room',
    objectKinds: ['office', 'table', 'machine'],
    minCoverage: 0.7,
  },
  {
    id: 'reduction_display_gallery',
    intent: 'place to display art with paintings and plinths',
    reductionId: 'display_gallery',
    biome: 'room',
    objectKinds: ['museum', 'monument'],
    minCoverage: 0.65,
  },
  {
    id: 'reduction_performance_stage',
    intent: 'place to perform with rows of seats and red curtains',
    reductionId: 'performance_stage',
    biome: 'room',
    objectKinds: ['theater', 'chair'],
    minCoverage: 0.65,
  },
  {
    id: 'reduction_defended_keep',
    intent: 'place to defend with walls around a keep on a ridge',
    reductionId: 'defended_keep',
    biome: 'mountain',
    objectKinds: ['castle', 'wall', 'moat', 'drawbridge'],
    minCoverage: 0.7,
  },
];

const RANK_CASES = [
  ['street bazaar with cloth awnings', 'tree:structure.market'],
  ['royal residence with defensive walls on a ridge', 'tree:structure.fortified'],
  ['white nothingness with one red door', 'void'],
  ['place to cook with cabinets', 'table'],
  ['railway station with tracks', 'tree:structure.transportHub'],
  ['chemistry lab with test tubes', 'tree:interior.room.laboratory'],
  ['lecture room with a chalkboard', 'tree:interior.room.classroom'],
  ['small cafe with warm lights', 'tree:interior.room.restaurant'],
  ['place to perform with curtains', 'tree:interior.room.theater'],
  ['defensive keep with moat', 'tree:structure.fortified'],
  ['castle drawbridge', 'tree:structure.defense.drawbridge'],
];

const LAYER_CASES = [
  {
    id: 'layers_fortified_city_action',
    intent: 'dragon circling a ruined castle over berlin',
    blueprintIds: ['creature', 'fortified', 'urban_block'],
    desire: 'fortification',
    renderDetailMin: 3,
  },
  {
    id: 'layers_open_objects_keep_color_local',
    intent: 'a lavender microscope beside a brass staircase inside a museum',
    blueprintIds: ['machine', 'stairs', 'room_set'],
    objectColors: [['microscope', 'lavender'], ['staircase', 'brass']],
    absentObjectColors: [['museum', 'lavender'], ['museum', 'brass']],
    renderDetailMin: 3,
  },
];

let failed = 0;

for (const c of CASES) {
  const plan = buildWorldPlan(c.intent);
  const failures = [];
  const reductions = plan.evidence.graphReduction.reductions.map((r) => r.id);
  if (!reductions.includes(c.reductionId)) failures.push(`missing reduction ${c.reductionId}`);
  if (c.biome && plan.biome !== c.biome) failures.push(`biome ${plan.biome} != ${c.biome}`);
  if (c.time && plan.time !== c.time) failures.push(`time ${plan.time} != ${c.time}`);
  const objectKinds = new Set(plan.objects.map((o) => o.kind));
  for (const kind of c.objectKinds || []) if (!objectKinds.has(kind)) failures.push(`missing object ${kind}`);
  if (plan.unresolvedTerms.length) failures.push(`unresolved terms: ${plan.unresolvedTerms.join(', ')}`);
  if (plan.evidence.graphReduction.coverage.ratio < c.minCoverage) {
    failures.push(`coverage ${plan.evidence.graphReduction.coverage.ratio} < ${c.minCoverage}`);
  }
  report(c.id, failures);
}

for (const [intent, conceptId] of RANK_CASES) {
  const ranks = rankSemanticConcepts(intent, { topK: 6, minScore: 0.5 });
  report(`rank_${conceptId}`, ranks.some((r) => r.conceptId === conceptId) ? [] : [`missing rank ${conceptId}: ${ranks.map((r) => r.conceptId).join(', ')}`]);
}

for (const c of LAYER_CASES) {
  const plan = buildWorldPlan(c.intent);
  const failures = [];
  const layers = plan.semanticLayers;
  if (!layers) failures.push('missing semantic layers');
  const blueprintIds = new Set(layers?.conceptGraph?.nodes?.map((n) => n.blueprintId) || []);
  for (const id of c.blueprintIds || []) if (!blueprintIds.has(id)) failures.push(`missing blueprint ${id}`);
  if (c.desire && plan.intentState?.sceneFunction?.id !== c.desire) failures.push(`desire ${plan.intentState?.sceneFunction?.id} != ${c.desire}`);
  const detailCount = (layers?.conceptGraph?.nodes || []).reduce((sum, n) => sum + (n.program?.detailParts?.length || 0), 0);
  if (detailCount < c.renderDetailMin) failures.push(`detail count ${detailCount} < ${c.renderDetailMin}`);
  for (const [kind, color] of c.objectColors || []) {
    if (!plan.objects.some((o) => o.kind === kind && o.color === color)) failures.push(`missing ${color} ${kind}`);
  }
  for (const [kind, color] of c.absentObjectColors || []) {
    if (plan.objects.some((o) => o.kind === kind && o.color === color)) failures.push(`unexpected ${color} ${kind}`);
  }
  report(c.id, failures);
}

const first = reduceIntentGraph('imperial residence with towers and a courtyard', { concepts: WORLD_CONCEPTS });
const second = reduceIntentGraph('royal residence with defensive walls on a ridge', { concepts: WORLD_CONCEPTS });
report('shape_cache_records_subgraphs', first.shapeHash && second.shapeHash ? [] : ['missing shape hash']);
const third = reduceIntentGraph('imperial residence with towers and a courtyard', { concepts: WORLD_CONCEPTS });
report('shape_cache_hit', third.cacheHit ? [] : ['expected cache hit']);
const stale = reduceIntentGraph('imperial residence with towers and a courtyard', {
  concepts: WORLD_CONCEPTS,
  cacheContext: { forced: 'schema-change' },
});
report('shape_cache_context_invalidation', stale.cacheHit ? ['expected context-key invalidation'] : []);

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
const total = CASES.length + RANK_CASES.length + LAYER_CASES.length + 3;
console.log(`${total - failed}/${total} semantic reducer checks passed`);
process.exit(failed ? 1 : 0);
