#!/usr/bin/env node
// node public/labs/grid/dream/trace-intent.mjs "snowy pine forest at dusk with cabin"
// Dumps every stage of the DreamRuntime pipeline so we can prove the intent path
// actually produces a usable spec. Compare against what the browser shows.

import { compose } from './compose.js';
import { compileToSpec } from './compile.js';
import { validateSpec } from './validate.js';
import { synthesizeV3 } from './synthesize-v3.js';
import { selectPriors } from './select-priors.js';
import { SCENE_COMPONENTS } from './catalog.js';
import { SCENE_PROFILE } from './profile.js';
import { scoreSpec } from './quality-scorer.js';

const args = process.argv.slice(2);
const showFull = args.includes('--full');
const intent = args.filter((arg) => !arg.startsWith('--')).join(' ').trim() || 'snowy pine forest at dusk with cabin and fireflies';

const seed = (() => {
  let h = 2166136261;
  for (let i = 0; i < intent.length; i++) { h ^= intent.charCodeAt(i); h = (h * 16777619) >>> 0; }
  return h || 1;
})();

console.log(`# DreamRuntime trace`);
console.log(`intent: ${JSON.stringify(intent)}`);
console.log(`seed:   ${seed}`);
console.log();

console.log('## Stage 1: priors (top 12)');
const ranked = selectPriors({ intentText: intent, components: SCENE_COMPONENTS, profile: SCENE_PROFILE });
for (const r of ranked.slice(0, 12)) {
  console.log(`  ${r.score.toFixed(3)}  ${r.component.componentId}`);
}
console.log();

console.log('## Stage 2: compose (CG)');
const cg = compose({ intentText: intent, seed });
const prov = cg.provenance;
console.log(`  graphId: ${cg.graphId}`);
console.log(`  provenance: time=${prov.time} biome=${prov.biome}${prov.secondaryBiome ? ` secondary=${prov.secondaryBiome}` : ''} density=${prov.density || 'normal'}`);
if (prov.moods?.length) console.log(`  moods: ${prov.moods.join(', ')}`);
if (prov.color) console.log(`  color: ${prov.color.word} → [${prov.color.color.map((v) => v.toFixed(2)).join(', ')}]`);
console.log(`  features: ${Object.entries(prov.features).filter(([, v]) => v).map(([k]) => k).join(', ') || '(none)'}`);
if (prov.worldPlan) {
  const concepts = prov.worldPlan.evidence?.concepts?.map((c) => {
    const normalized = c.phrase === c.canonicalPhrase ? c.phrase : `${c.phrase}~${c.canonicalPhrase}`;
    const suffix = c.matchKind === 'fuzzy' ? `:${c.similarity}` : '';
    return `${c.id}:${JSON.stringify(normalized)}${suffix}`;
  }).join(', ') || '(none)';
  const objects = prov.worldPlan.objects?.map((o) => `${o.kind}×${o.count}${o.color ? `:${o.color}` : ''}`).join(', ') || '(none)';
  console.log(`  world concepts: ${concepts}`);
  console.log(`  world objects: ${objects}`);
  const layers = prov.worldPlan.semanticLayers;
  if (layers) {
    const desire = layers.desireGraph?.summary || {};
    const conceptSummary = layers.conceptGraph?.nodes?.map((n) => `${n.kind}<${n.blueprintId}>:${n.parts.filter((p) => p.required).length}+${n.parts.filter((p) => !p.required).length}`).join(', ') || '(none)';
    console.log(`  desire graph: domain=${desire.domain || 'none'} desire=${desire.desire || 'none'} form=${desire.spatialForm || 'none'} tone=${desire.renderTone || 'none'}`);
    console.log(`  concept graph: ${conceptSummary}`);
    console.log(`  experience graph: camera=${layers.experienceGraph?.cameraMode || 'none'} focal=${layers.experienceGraph?.focalObjectId || 'none'}`);
  }
  if (prov.worldPlan.unresolvedTerms?.length) console.log(`  unresolved: ${prov.worldPlan.unresolvedTerms.join(', ')}`);
}
console.log(`  nodes (${cg.nodes.length}): ${cg.nodes.map((n) => n.componentId).join(', ')}`);
console.log();

console.log('## Stage 3: compile (v2 spec from CG)');
const compiled = compileToSpec(cg);
console.log(`  meshes:   ${compiled.meshes?.length || 0}`);
console.log(`  scatters: ${compiled.scatters?.length || 0}`);
console.log(`  materials:${Object.keys(compiled.materials || {}).length}`);
console.log(`  ground:   kind=${compiled.ground?.kind} material=${compiled.ground?.materialId}`);
console.log();

console.log('## Stage 4: synthesize v3 (lights/particles/audio/decals/paths/probes)');
synthesizeV3(compiled, cg.provenance);
console.log(`  lights:    ${compiled.lights?.length || 0}`);
console.log(`  particles: ${compiled.particles?.length || 0}`);
console.log(`  decals:    ${compiled.decals?.length || 0}`);
console.log(`  paths:     ${compiled.paths?.length || 0}`);
console.log(`  probes:    ${compiled.probes?.length || 0}`);
console.log(`  audio:     ${compiled.audio ? `${compiled.audio.ambient.length} ambient · zone=${compiled.audio.zones[0].preset}` : '(none)'}`);
console.log(`  environment: time=${compiled.environment?.time} biome=${compiled.environment?.biome} weather=${compiled.environment?.weather}`);
console.log();

console.log('## Stage 5: validate');
const decision = validateSpec(compiled);
console.log(`  kind: ${decision.kind}`);
if (decision.summary) console.log(`  summary: ${decision.summary}`);
if (decision.properties?.length) {
  console.log(`  properties:`);
  for (const p of decision.properties.slice(0, 8)) console.log(`    ${p.code}: ${p.status}`);
}
console.log();

console.log('## Stage 6: quality scorer');
const q = scoreSpec(decision.kind === 'accept' ? decision.spec : compiled, {
  intentText: intent,
  provenance: cg.provenance,
  nodes: cg.nodes,
});
console.log(`  score: ${q.score} / 100`);
if (q.reasons.length) console.log(`  reasons: ${q.reasons.join('; ')}`);
console.log();

if (showFull) {
  console.log('## Full spec (decision.spec):');
  console.log(JSON.stringify(decision.kind === 'accept' ? decision.spec : compiled, null, 2));
}
