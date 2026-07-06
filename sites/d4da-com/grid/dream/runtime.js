import { compose } from './compose.js';
import { compileToSpec } from './compile.js';
import { validateSpec } from './validate.js';
import { sha256Hex } from './util.js';
import { synthesizeV3 } from './synthesize-v3.js';
import { DopplerIntentAnalyzer } from './doppler-intent.js';
import { rankSemanticConceptsGpu } from './semantic-ranker-gpu.js';
import {
  createGridContextualArtifact,
  createGridStageBoundaryTrace,
} from '../plasma/artifacts.js';

export function enrichIntent(packet) {
  const parts = [];
  if (packet.text) parts.push(packet.text);
  for (const att of packet.attachments || []) {
    if (!att) continue;
    if (att.type === 'text' && att.value) parts.push(att.value.slice(0, 2000));
    else if (att.type === 'image') parts.push(`[reference image: ${nameAsTokens(att.name)}]`);
    else if (att.type === 'audio') parts.push(`[audio reference: ${nameAsTokens(att.name)}]`);
  }
  return parts.join('\n').trim();
}

function nameAsTokens(name) {
  return (name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ').toLowerCase();
}

export class DreamRuntime {
  constructor(opts = {}) {
    this.device = opts.device || null;
    this.dopplerIntent = new DopplerIntentAnalyzer(opts.doppler || {});
  }

  async runIntent(packet, ctx) {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Intent runtime execution timed out after 15 seconds.')), 15000)
    );
    const runPromise = (async () => {
      const onStatus = ctx?.onStatus || (() => {});
      const isAborted = ctx?.isAborted || (() => false);

      const intentText = enrichIntent(packet);
      if (!intentText) return { error: 'empty intent. add text or attach a text/image file with a meaningful filename.' };

      const attachmentTags = (packet.attachments || []).map((a) => a.type).filter(Boolean);
      onStatus(`encoding intent${attachmentTags.length ? ` (+${attachmentTags.length} attachments)` : ''}…`, 'info');
      await sleep(30);
      if (isAborted()) return { aborted: true };

      onStatus(this.device ? 'reducing semantic graph on WebGPU…' : 'reducing semantic graph…', 'info');
      const semanticHints = await this.rankSemanticHints(intentText);
      if (isAborted()) return { aborted: true };

      const dopplerHints = await this.runDopplerIntent(intentText, { onStatus, isAborted });
      if (dopplerHints?.aborted) return { aborted: true };

      onStatus('selecting priors…', 'info');
      await sleep(50);
      if (isAborted()) return { aborted: true };

      onStatus('composing scene graph…', 'info');
      const cg = compose({ intentText, seed: packet.seed || 1, semanticHints, dopplerHints });
      const cgHash = await sha256Hex(cg);
      await sleep(40);
      if (isAborted()) return { aborted: true };

      onStatus(`compiling effects (${cg.nodes.length} nodes)…`, 'info');
      const compiled = compileToSpec(cg);
      synthesizeV3(compiled, cg.provenance);
      await sleep(30);
      if (isAborted()) return { aborted: true };

      onStatus('checking policy…', 'info');
      const decision = validateSpec(compiled);
      if (decision.kind === 'reject') {
        return { error: decision.summary };
      }
      const plasma = await buildGridPlasmaRun({
        packet,
        intentText,
        semanticHints,
        dopplerHints,
        cg,
        compiled,
        decision,
      });

      return {
        spec: decision.spec,
        summary: `composed via dream pipeline (${cg.nodes.length} nodes, ${decision.spec.meshes.length} meshes, ${decision.spec.scatters.length} scatters)`,
        receipt: {
          cgHash: cgHash.slice(0, 16),
          doppler: dopplerHints ? summarizeDopplerHints(dopplerHints) : null,
          provenance: cg.provenance,
          properties: decision.properties,
          validation: decision.receipt,
          modelHealth: {
            webGpuActive: !!this.device,
            dopplerActive: this.dopplerIntent.active,
            dopplerStatus: this.dopplerIntent.active ? (dopplerHints && !dopplerHints.unavailable ? 'ok' : 'unavailable') : 'disabled',
            semanticRankerStatus: this.device ? 'ok' : 'failed'
          }
        },
        plasma,
      };
    })();

    return Promise.race([runPromise, timeoutPromise]);
  }

  async runDopplerIntent(intentText, ctx) {
    if (!this.dopplerIntent.active) return null;
    const result = await this.dopplerIntent.analyze(intentText, ctx);
    if (!result) return null;
    if (result.unavailable) {
      ctx?.onStatus?.(`Doppler unavailable: ${result.reason}`, 'warn');
      return result;
    }
    ctx?.onStatus?.(
      `Doppler hints: ${result.objects?.length || 0} objects, ${result.relations?.length || 0} relations`,
      'info'
    );
    return result;
  }

  async rankSemanticHints(intentText) {
    if (!this.device) {
      throw new Error('production path requires a model-backed embedding but WebGPU device is unavailable.');
    }
    try {
      return await rankSemanticConceptsGpu(this.device, intentText, { topK: 10, minScore: 0.62 });
    } catch (e) {
      throw new Error(`semantic WebGPU ranker failed: ${e.message}`);
    }
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function summarizeDopplerHints(hints) {
  if (!hints || hints.unavailable) return hints || null;
  return {
    source: hints.source,
    hintVersion: hints.hintVersion,
    biome: hints.biome,
    time: hints.time,
    objects: (hints.objects || []).map((o) => ({ kind: o.kind, assembly: o.assembly, confidence: o.confidence })),
    relations: hints.relations || [],
    confidence: hints.confidence,
  };
}

async function buildGridPlasmaRun({
  packet,
  intentText,
  semanticHints,
  dopplerHints,
  cg,
  compiled,
  decision,
}) {
  const createdAt = new Date().toISOString();
  const worldPlan = cg?.provenance?.worldPlan || cg?.nodes?.find((node) => node?.params?.worldPlan)?.params?.worldPlan || null;
  const conceptGraph = worldPlan?.semanticLayers?.conceptGraph || null;
  const eventGraph = worldPlan?.eventGraph || worldPlan?.evidence?.eventGraph || null;
  const artifacts = {};

  artifacts.intent_packet = await createGridContextualArtifact({
    version: 1,
    text: packet?.text || '',
    attachmentTypes: (packet?.attachments || []).map((item) => item?.type).filter(Boolean),
    seed: packet?.seed || 1,
  }, { stageId: 'intent_packet', createdAt });
  artifacts.scene_intent_contract = await createGridContextualArtifact(
    worldPlan?.intentContract || worldPlan?.evidence?.intentContract || { version: 1, contractVersion: 'grid.scene-intent-contract.empty', textHash: null },
    { stageId: 'scene_intent_contract', createdAt }
  );
  artifacts.world_plan = await createGridContextualArtifact(worldPlan || {
    version: 1,
    intentText,
    semanticHints,
    dopplerHints,
  }, { stageId: 'world_plan', createdAt });
  if (conceptGraph) {
    artifacts.concept_graph = await createGridContextualArtifact(conceptGraph, { stageId: 'concept_graph', createdAt });
  }
  if (eventGraph) {
    artifacts.event_graph = await createGridContextualArtifact(eventGraph, { stageId: 'event_graph', createdAt });
  }
  artifacts.primitive_priors = await createGridContextualArtifact({
    version: 1,
    components: worldPlan?.components || [],
    selectedComponentIds: (cg?.nodes || []).map((node) => node.componentId).filter(Boolean),
    semanticHintCount: semanticHints?.length || 0,
    dopplerHintSummary: summarizeDopplerHints(dopplerHints),
  }, { stageId: 'primitive_priors', createdAt });
  artifacts.scene_composition_graph = await createGridContextualArtifact(cg, { stageId: 'scene_composition_graph', createdAt });
  artifacts.style_controls = await createGridContextualArtifact({
    version: 1,
    time: worldPlan?.time || null,
    biome: worldPlan?.biome || null,
    secondaryBiome: worldPlan?.secondaryBiome || null,
    density: worldPlan?.density || null,
    color: worldPlan?.color || null,
    moods: worldPlan?.moods || [],
    cameraIntent: worldPlan?.cameraIntent || null,
  }, { stageId: 'style_controls', createdAt });
  artifacts.scene_spec = await createGridContextualArtifact(decision.spec, { stageId: 'scene_spec', createdAt });
  artifacts.scene_validation = await createGridContextualArtifact({
    version: 1,
    kind: decision.kind,
    summary: decision.summary || '',
    receipt: decision.receipt,
    properties: decision.properties || [],
  }, { stageId: 'scene_validation', createdAt });
  artifacts.renderer_application = await createGridContextualArtifact({
    version: 1,
    renderer: 'grid.webgpu.scene-spec',
    meshCount: decision.spec?.meshes?.length || 0,
    scatterCount: decision.spec?.scatters?.length || 0,
    materialCount: decision.spec?.materials?.length || 0,
    camera: decision.spec?.camera || null,
  }, { stageId: 'renderer_application', createdAt });

  return {
    profileId: 'grid.v0',
    createdAt,
    artifacts,
    stageTraces: await buildGridStageTraces(artifacts, createdAt),
  };
}

async function buildGridStageTraces(artifacts, createdAt) {
  const specs = [
    {
      stageId: 'intent_packet',
      stageLabel: 'grid.intent_packet',
      implementationRef: 'local://public/labs/grid/app/intent-app.js#buildIntentPacket',
      inputs: [],
      outputs: ['intent_packet'],
    },
    {
      stageId: 'scene_intent_contract',
      stageLabel: 'grid.scene_intent_contract',
      implementationRef: 'local://public/labs/grid/dream/scene-intent-contract.js#buildSceneIntentContract',
      inputs: ['intent_packet'],
      outputs: ['scene_intent_contract'],
    },
    {
      stageId: 'world_plan',
      stageLabel: 'grid.semantic_decomposition',
      implementationRef: 'local://public/labs/grid/dream/intent-world.js#buildWorldPlan',
      inputs: ['scene_intent_contract'],
      outputs: ['world_plan', 'concept_graph', 'event_graph'],
    },
    {
      stageId: 'primitive_priors',
      stageLabel: 'grid.primitive_priors',
      implementationRef: 'local://public/labs/grid/dream/select-priors.js#selectPriors',
      inputs: ['world_plan', 'concept_graph', 'event_graph'],
      outputs: ['primitive_priors'],
    },
    {
      stageId: 'scene_composition_graph',
      stageLabel: 'grid.scene_composition_graph',
      implementationRef: 'local://public/labs/grid/dream/compose.js#compose',
      inputs: ['primitive_priors', 'world_plan'],
      outputs: ['scene_composition_graph'],
    },
    {
      stageId: 'style_controls',
      stageLabel: 'grid.style_controls',
      implementationRef: 'local://public/labs/grid/dream/sceneprops.js#detectMood',
      inputs: ['world_plan', 'scene_composition_graph'],
      outputs: ['style_controls'],
    },
    {
      stageId: 'scene_spec',
      stageLabel: 'grid.scene_spec',
      implementationRef: 'local://public/labs/grid/dream/compile.js#compileToSpec',
      inputs: ['scene_composition_graph', 'style_controls'],
      outputs: ['scene_spec'],
    },
    {
      stageId: 'scene_validation',
      stageLabel: 'grid.scene_validation',
      implementationRef: 'local://public/labs/grid/dream/validate.js#validateSpec',
      inputs: ['scene_spec'],
      outputs: ['scene_validation'],
    },
    {
      stageId: 'renderer_application',
      stageLabel: 'grid.renderer_application',
      implementationRef: 'local://public/labs/grid/engine/scene-spec.js#applySceneSpec',
      inputs: ['scene_spec', 'scene_validation'],
      outputs: ['renderer_application'],
    },
  ];
  const traces = [];
  for (const spec of specs) {
    const outputArtifacts = collectArtifacts(artifacts, spec.outputs);
    if (!outputArtifacts.length) continue;
    traces.push(await createGridStageBoundaryTrace({
      stageId: spec.stageId,
      stageLabel: spec.stageLabel,
      implementationRef: spec.implementationRef,
      inputArtifacts: collectArtifacts(artifacts, spec.inputs),
      outputArtifacts,
      createdAt,
      metadata: {
        outputKeys: spec.outputs.filter((key) => artifacts[key]),
      },
    }));
  }
  return traces;
}

function collectArtifacts(artifacts, keys) {
  return keys.map((key) => artifacts[key]).filter(Boolean);
}
