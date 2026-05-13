#!/usr/bin/env node
import { buildWorldPlan } from './intent-world.js';
import { INTENT_CLASSIFIER_VERSION } from './intent-classifiers.js';

const CASES = [
  {
    id: 'classifier_learning_grid',
    intent: 'place to learn with desks and a chalkboard',
    expect: { domain: 'interior_room', sceneFunction: 'learning', spatialForm: 'grid_room', layoutMode: 'grid_room', objectKinds: ['classroom', 'table', 'chair'] },
  },
  {
    id: 'classifier_dining_grid',
    intent: 'small cafe with a counter and menu board',
    expect: { domain: 'interior_room', sceneFunction: 'dining', spatialForm: 'grid_room', layoutMode: 'grid_room', objectKinds: ['restaurant', 'table', 'chair'] },
  },
  {
    id: 'classifier_work_grid',
    intent: 'place to work with desks and monitors',
    expect: { domain: 'interior_room', sceneFunction: 'work', spatialForm: 'grid_room', renderTone: 'futuristic', componentIds: ['scene/neon-pillars'], objectKinds: ['office', 'machine'] },
  },
  {
    id: 'classifier_gallery_wall',
    intent: 'place to display art with paintings and plinths',
    expect: { domain: 'interior_room', sceneFunction: 'display', spatialForm: 'gallery_wall', layoutMode: 'gallery_wall', objectKinds: ['museum', 'monument'] },
  },
  {
    id: 'classifier_transport_axis',
    intent: 'rainy train station platform at night with benches and a clock',
    expect: { domain: 'transport', sceneFunction: 'transport', spatialForm: 'corridor_axis', layoutMode: 'corridor_axis', objectKinds: ['station', 'train', 'chair'] },
  },
  {
    id: 'classifier_offworld_research',
    intent: 'lunar research outpost with airlocks and a rover under two moons',
    expect: { domain: 'offworld', renderTone: 'futuristic', objectKinds: ['research_base', 'vehicle', 'spacecraft'], componentIds: ['scene/celestial'] },
  },
  {
    id: 'classifier_theater_stage',
    intent: 'small theater stage with rows of seats and red curtains',
    expect: { domain: 'interior_room', sceneFunction: 'performance', spatialForm: 'stage_front', renderTone: 'dramatic', layoutMode: 'stage_front', objectKinds: ['theater', 'chair'] },
  },
  {
    id: 'classifier_indirect_performance',
    intent: 'place to perform with rows of seats and red curtains',
    expect: { domain: 'interior_room', sceneFunction: 'performance', spatialForm: 'stage_front', renderTone: 'dramatic', layoutMode: 'stage_front', objectKinds: ['theater', 'chair'] },
  },
  {
    id: 'classifier_typo_castle_high_ground',
    intent: 'astlee on a hill',
    expect: { domain: 'outdoor_natural', spatialForm: 'landmark_on_high_ground', layoutMode: 'landmark_high', objectKinds: ['castle'] },
  },
  {
    id: 'classifier_defensive_castle_program',
    intent: 'castle with a moat and drawbridge on a hill',
    expect: { domain: 'outdoor_natural', sceneFunction: 'fortification', spatialForm: 'landmark_on_high_ground', layoutMode: 'landmark_high', objectKinds: ['castle', 'moat', 'drawbridge'] },
  },
  {
    id: 'classifier_bedroom_object_program',
    intent: "child's bedroom with bed by the window and toys",
    expect: { domain: 'interior_room', sceneFunction: 'dwelling', spatialForm: 'room_shell', layoutMode: 'room_shell', objectKinds: ['bed', 'window', 'toy'] },
  },
  {
    id: 'classifier_market_fountain_plaza',
    intent: 'market around a fountain at night',
    expect: { domain: 'built_urban', sceneFunction: 'market', spatialForm: 'plaza_cluster', layoutMode: 'plaza_cluster', objectKinds: ['market', 'fountain'] },
  },
];

let failed = 0;

for (const c of CASES) {
  const plan = buildWorldPlan(c.intent);
  const state = plan.intentState;
  const failures = [];
  if (state?.classifierVersion !== INTENT_CLASSIFIER_VERSION) failures.push(`classifierVersion ${state?.classifierVersion} != ${INTENT_CLASSIFIER_VERSION}`);
  expectEq(failures, 'domain', state.domain?.id, c.expect.domain);
  expectEq(failures, 'sceneFunction', state.sceneFunction?.id, c.expect.sceneFunction);
  expectEq(failures, 'spatialForm', state.spatialForm?.id, c.expect.spatialForm);
  expectEq(failures, 'renderTone', state.renderTone?.id, c.expect.renderTone);
  expectEq(failures, 'layoutMode', state.compositionDirectives?.layoutMode, c.expect.layoutMode);

  const objectKinds = new Set((plan.objects || []).map((o) => o.kind));
  for (const kind of c.expect.objectKinds || []) {
    if (!objectKinds.has(kind)) failures.push(`missing object ${kind}`);
  }

  const componentIds = new Set((plan.components || []).map((p) => p.componentId));
  for (const id of c.expect.componentIds || []) {
    if (!componentIds.has(id)) failures.push(`missing component ${id}`);
  }

  report(c.id, failures);
}

function expectEq(failures, label, actual, expected) {
  if (expected && actual !== expected) failures.push(`${label} ${actual} != ${expected}`);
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
console.log(`${CASES.length - failed}/${CASES.length} intent classifier checks passed`);
process.exit(failed ? 1 : 0);
