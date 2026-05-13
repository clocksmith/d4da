#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { KNOWN_GOOD_INTENTS, evaluateIntent } from './examples.js';
import { scoreSpec } from './quality-scorer.js';
import { buildSemanticTrainingRow, semanticRowsToJsonl } from './semantic-training.js';

const rows = KNOWN_GOOD_INTENTS.map((example) => {
  const { cg, spec, decision } = evaluateIntent(example.intent, example.seed);
  const quality = scoreSpec(spec, { intentText: example.intent, provenance: cg.provenance, nodes: cg.nodes });
  return buildSemanticTrainingRow({
    sourceId: example.id,
    intentText: example.intent,
    cg,
    spec,
    decision,
    quality,
  });
});

const jsonl = semanticRowsToJsonl(rows);
const outPath = process.argv[2];

if (outPath) {
  writeFileSync(outPath, jsonl);
} else {
  process.stdout.write(jsonl);
}

console.error(`semantic training rows: ${rows.length}`);
