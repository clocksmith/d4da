#!/usr/bin/env node
import { KNOWN_GOOD_INTENTS, checkAll, checkScorerCases } from './examples.js';

const results = checkAll(KNOWN_GOOD_INTENTS);
const scorerResults = checkScorerCases();
let failed = 0;

for (const r of results) {
  if (r.ok) {
    console.log(`PASS  ${r.id}  (cg=${r.cg.nodes.length} nodes, meshes=${r.spec.meshes.length}, scatters=${r.spec.scatters.length})`);
  } else {
    failed++;
    console.log(`FAIL  ${r.id}`);
    console.log(`      intent: ${r.intent}`);
    for (const f of r.failures) console.log(`      - ${f}`);
    console.log(`      cg.provenance: time=${r.cg.provenance.time} biome=${r.cg.provenance.biome}`);
    console.log(`      cg.nodes: [${r.cg.nodes.map((n) => n.componentId).join(', ')}]`);
    console.log(`      materials: [${Object.keys(r.spec.materials).join(', ')}]`);
  }
}

for (const r of scorerResults) {
  if (r.ok) {
    console.log(`PASS  ${r.id}  (score=${r.quality.score}, reasons=${r.quality.reasons.length})`);
  } else {
    failed++;
    console.log(`FAIL  ${r.id}`);
    console.log(`      intent: ${r.intent}`);
    for (const f of r.failures) console.log(`      - ${f}`);
    console.log(`      score: ${r.quality.score}`);
    console.log(`      reasons: ${r.quality.reasons.join('; ')}`);
  }
}

console.log('---');
console.log(`${results.length + scorerResults.length - failed}/${results.length + scorerResults.length} passed`);
process.exit(failed ? 1 : 0);
