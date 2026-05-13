#!/usr/bin/env node
import { compose } from './compose.js';
import { compileToSpec } from './compile.js';
import { validateEventGraph } from './event-graph.js';
import { PRIMITIVE_CAPABILITY_REGISTRY_VERSION } from './primitive-capabilities.js';
import { validateWorldConceptGraph } from './world-concept-graph.js';
import { WORLD_CONCEPTS, WORLD_CONCEPT_RULES_VERSION } from './world-concepts.js';
import { OPEN_OBJECT_ASSEMBLY_RULES, OPEN_OBJECT_RULES_VERSION } from './world-object-rules.js';
import { WORLD_BLUEPRINTS, WORLD_BLUEPRINTS_VERSION, WORLD_PART_VOCABULARY } from './world-blueprints.js';
import { WORLD_PLAN_STAGE_ORDER } from './world-plan-stages.js';

const FIXTURES = [
  {
    id: 'london_street_buses',
    intent: 'London street with old buildings and red buses at dusk',
    objects: ['city_blocks', 'building', 'vehicle'],
    biome: 'city',
    minMeshes: 28,
  },
  {
    id: 'berlin_airport_runway',
    intent: 'Berlin airport terminal with airplanes waiting on the runway',
    objects: ['airport', 'airplane'],
    events: ['waiting'],
    biome: 'city',
    minMeshes: 22,
  },
  {
    id: 'castle_moat_hill',
    intent: 'castle on a hill with a moat and drawbridge',
    objects: ['castle', 'moat', 'drawbridge'],
    anchors: [['moat', 'around:castle'], ['drawbridge', 'front:castle']],
    minMeshes: 24,
  },
  {
    id: 'animal_ruined_building',
    intent: 'wolf outside a ruined stone building under moonlight',
    objects: ['wolf', 'building'],
    minMeshes: 14,
  },
  {
    id: 'furniture_object_focus',
    intent: 'silver violin on a wooden chair in a quiet room',
    objects: ['violin', 'chair'],
    anchors: [['violin', 'on:chair']],
    biome: 'room',
    minMeshes: 12,
  },
  {
    id: 'dragon_chasing_bus',
    intent: 'dragon chasing a bus through rainy city streets',
    objects: ['dragon', 'bus'],
    events: ['chasing'],
    biome: 'city',
    minMeshes: 18,
  },
  {
    id: 'lightning_strikes_tower',
    intent: 'lightning strikes a tower above a dark village',
    objects: ['tower'],
    events: ['strike'],
    minMeshes: 14,
  },
  {
    id: 'people_waiting_airport_terminal',
    intent: 'people waiting inside a glass airport terminal near ticket counters',
    objects: ['people', 'airport', 'terminal'],
    events: ['waiting'],
    biome: 'city',
    minMeshes: 22,
  },
  {
    id: 'shopping_mall_atrium_escalators',
    intent: 'shopping mall with escalators, glass atrium, storefronts and crowds',
    objects: ['mall', 'escalator', 'atrium', 'crowd'],
    minMeshes: 20,
  },
  {
    id: 'kangaroo_near_wind_turbine',
    intent: 'kangaroo near a wind turbine on a dry hillside',
    objects: ['kangaroo', 'wind turbine'],
    anchors: [['kangaroo', 'near:turbine']],
    minMeshes: 16,
  },
  {
    id: 'blue_sofa_lamp_room',
    intent: 'blue sofa beside a brass lamp in a small apartment room',
    objects: ['sofa', 'lamp'],
    anchors: [['sofa', 'beside:lamp']],
    biome: 'room',
    minMeshes: 12,
  },
];

const staticFailures = validateStaticAssets();
if (staticFailures.length) {
  for (const failure of staticFailures) console.log(`FAIL  static_assets  ${failure}`);
  process.exit(1);
}

let failed = 0;
for (const fixture of FIXTURES) {
  const cg = compose({ intentText: fixture.intent, seed: 77 });
  const spec = compileToSpec(cg);
  const plan = cg.provenance.worldPlan;
  const objectKinds = new Set((plan.objects || []).map((obj) => obj.kind));
  const eventKinds = new Set((plan.eventGraph?.events || []).map((event) => event.action));
  const failures = [];
  const stageOrder = plan.stageTrace?.stages?.map((stage) => stage.stage) || [];
  const graphValidation = validateWorldConceptGraph(plan.semanticLayers?.conceptGraph);
  const eventValidation = validateEventGraph(plan.eventGraph);

  if (fixture.biome && plan.biome !== fixture.biome) failures.push(`biome ${plan.biome} != ${fixture.biome}`);
  for (const kind of fixture.objects || []) {
    if (!hasObjectTerm(plan.objects || [], kind)) failures.push(`missing object: ${kind}`);
  }
  for (const action of fixture.events || []) {
    if (!eventKinds.has(action)) failures.push(`missing event: ${action}`);
  }
  for (const [kind, anchor] of fixture.anchors || []) {
    const obj = findObjectTerm(plan.objects || [], kind);
    if (!obj || obj.layout?.anchor !== anchor) failures.push(`anchor ${kind} ${obj?.layout?.anchor || 'missing'} != ${anchor}`);
  }
  if ((spec.meshes || []).length < fixture.minMeshes) failures.push(`mesh count ${spec.meshes.length} < ${fixture.minMeshes}`);
  if (!plan.stageTrace?.stages?.length) failures.push('missing stage trace');
  if (stageOrder.join('|') !== WORLD_PLAN_STAGE_ORDER.join('|')) failures.push(`stage order ${stageOrder.join('>')} != ${WORLD_PLAN_STAGE_ORDER.join('>')}`);
  if (!graphValidation.ok) failures.push(`invalid concept graph: ${graphValidation.errors.join('; ')}`);
  if (!eventValidation.ok) failures.push(`invalid event graph: ${eventValidation.errors.join('; ')}`);
  for (const obj of plan.objects || []) {
    if (!obj.primitiveProgram) failures.push(`missing primitive program: ${obj.kind}`);
    else if (obj.primitiveProgram.capabilityRegistryVersion !== PRIMITIVE_CAPABILITY_REGISTRY_VERSION) {
      failures.push(`primitive registry mismatch: ${obj.kind}`);
    }
  }
  if ((plan.intentFidelity?.score || 0) < 88) failures.push(`fidelity ${plan.intentFidelity?.score || 0} < 88`);

  if (failures.length) {
    failed++;
    console.log(`FAIL  ${fixture.id}`);
    for (const f of failures) console.log(`      - ${f}`);
    console.log(`      objects: ${[...objectKinds].join(', ')}`);
    console.log(`      events: ${[...eventKinds].join(', ')}`);
    console.log(`      fidelity: ${plan.intentFidelity?.score}`);
  } else {
    console.log(`PASS  ${fixture.id}  (meshes=${spec.meshes.length}, score=${plan.intentFidelity.score})`);
  }
}

console.log('---');
console.log(`${FIXTURES.length - failed}/${FIXTURES.length} world fixtures passed`);
process.exit(failed ? 1 : 0);

function hasObjectTerm(objects, term) {
  return !!findObjectTerm(objects, term);
}

function findObjectTerm(objects, term) {
  const needle = String(term || '').toLowerCase();
  return objects.find((obj) => (
    obj.kind === needle
    || obj.subkind === needle
    || String(obj.phrase || '').toLowerCase().includes(needle)
    || String(obj.label || '').toLowerCase().includes(needle)
  ));
}

function validateStaticAssets() {
  const failures = [];
  if (WORLD_CONCEPT_RULES_VERSION !== 'grid.world-concepts.v1') failures.push('world concepts version mismatch');
  if (WORLD_BLUEPRINTS_VERSION !== 'grid.world-blueprints.v1') failures.push('blueprints version mismatch');
  if (OPEN_OBJECT_RULES_VERSION !== 'grid.open-object-rules.v1') failures.push('open object rules version mismatch');
  if (WORLD_CONCEPTS.length < 50) failures.push(`world concept catalog too small: ${WORLD_CONCEPTS.length}`);
  if (OPEN_OBJECT_ASSEMBLY_RULES.length < 20) failures.push(`open object rule catalog too small: ${OPEN_OBJECT_ASSEMBLY_RULES.length}`);
  if (WORLD_PART_VOCABULARY.length < 40) failures.push(`part vocabulary too small: ${WORLD_PART_VOCABULARY.length}`);
  for (const [blueprintId, blueprint] of Object.entries(WORLD_BLUEPRINTS)) {
    if (!Array.isArray(blueprint.parts) || !blueprint.parts.some((part) => part.required)) {
      failures.push(`blueprint lacks required parts: ${blueprintId}`);
    }
  }
  for (const requiredConcept of ['eiffel_tower', 'shibuya_crossing', 'castle', 'tree:structure.transport.airport', 'tree:place.city.global']) {
    if (!WORLD_CONCEPTS.some((concept) => concept.id === requiredConcept)) failures.push(`missing concept rule: ${requiredConcept}`);
  }
  return failures;
}
