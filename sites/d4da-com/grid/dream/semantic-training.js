import { meaningfulTokens, stableStringify } from './util.js';

export const SEMANTIC_TRAINING_SCHEMA_VERSION = 'grid.semantic.intent.v4';

export function buildSemanticTrainingRow({ sourceId, intentText, cg, spec, decision, quality, reviewer = 'known_good_suite' }) {
  const provenance = cg?.provenance || {};
  const worldPlan = provenance.worldPlan || {};
  const concepts = worldPlan.evidence?.concepts || [];
  const objects = worldPlan.objects || [];
  const componentIds = (cg?.nodes || []).map((n) => n.componentId);
  const materialIds = Object.keys(spec?.materials || {});

  return {
    schemaVersion: SEMANTIC_TRAINING_SCHEMA_VERSION,
    sourceId,
    reviewer,
    input: {
      text: String(intentText || ''),
      tokens: meaningfulTokens(intentText),
    },
    target: {
      biome: provenance.biome || null,
      time: provenance.time || null,
      cameraIntent: provenance.cameraIntent || null,
      componentIds,
      concepts: concepts.map((c) => ({
        id: c.id,
        phrase: c.phrase,
        canonicalPhrase: c.canonicalPhrase,
        matchKind: c.matchKind,
        similarity: c.similarity,
        assembly: c.assembly,
        conceptPath: c.conceptPath || [],
        reductionId: c.reductionId || null,
        modelId: c.modelId || null,
        modelScore: c.modelScore || null,
      })),
      objects: objects.map((o) => ({
        kind: o.kind,
        assembly: o.assembly,
        label: o.label,
        count: o.count,
        color: o.color,
        modifiers: o.modifiers || [],
        conceptPath: o.conceptPath || [],
        layout: o.layout ? {
          role: o.layout.role || null,
          anchor: o.layout.anchor || null,
          position: o.layout.position || null,
          reasons: o.layout.reasons || [],
        } : null,
      })),
      objectKinds: [...new Set(objects.map((o) => o.kind))],
      assemblies: [...new Set(objects.map((o) => o.assembly).filter(Boolean))],
      compositionFrames: (worldPlan.compositionFrames || []).map((f) => ({
        id: f.id,
        confidence: f.confidence,
        slots: (f.slots || []).map((s) => ({
          kind: s.kind,
          assembly: s.assembly || null,
          role: s.role || null,
          count: s.count || 1,
          required: !!s.required,
          materialized: !!s.materialized,
        })),
        edges: (f.edges || []).map((e) => ({
          kind: e.kind,
          from: e.from,
          to: e.to,
          required: !!e.required,
        })),
      })),
      materialIds,
      unresolvedTerms: worldPlan.unresolvedTerms || [],
      intentState: worldPlan.intentState ? {
        classifierVersion: worldPlan.intentState.classifierVersion || null,
        domain: worldPlan.intentState.domain?.id || null,
        sceneFunction: worldPlan.intentState.sceneFunction?.id || null,
        spatialForm: worldPlan.intentState.spatialForm?.id || null,
        renderTone: worldPlan.intentState.renderTone?.id || null,
        materialBiases: (worldPlan.intentState.materialBiases || []).map((m) => m.id),
        objectSlots: (worldPlan.intentState.objectSlots || []).map((s) => ({
          slotId: s.slotId || null,
          kind: s.kind,
          assembly: s.assembly || null,
          role: s.role || null,
          count: s.count || 1,
          source: s.source || null,
          materialize: !!s.materialize,
          signature: s.signature || null,
          required: !!s.required,
        })),
        typedProgram: worldPlan.intentState.typedProgram ? {
          form: worldPlan.intentState.typedProgram.form,
          signature: worldPlan.intentState.typedProgram.signature,
          stages: worldPlan.intentState.typedProgram.stages,
          slotSignatures: (worldPlan.intentState.typedProgram.slots || []).map((s) => s.signature),
        } : null,
        directives: {
          layoutMode: worldPlan.intentState.compositionDirectives?.layoutMode || null,
          defaultOutdoorScatter: worldPlan.intentState.compositionDirectives?.defaultOutdoorScatter ?? null,
          objectFocused: !!worldPlan.intentState.compositionDirectives?.objectFocused,
          componentBoostIds: (worldPlan.intentState.compositionDirectives?.componentBoosts || []).map((b) => b.id),
          moodBoosts: worldPlan.intentState.compositionDirectives?.moodBoosts || [],
        },
      } : null,
      coverage: worldPlan.coverage ? {
        version: worldPlan.coverage.version,
        deterministicRatio: worldPlan.coverage.deterministicRatio,
        coveredRatio: worldPlan.coverage.coveredRatio,
        learnedRatio: worldPlan.coverage.learnedRatio,
        totalTerms: worldPlan.coverage.totalTerms,
        residualTerms: worldPlan.coverage.residualTerms || [],
        bySource: worldPlan.coverage.bySource || {},
      } : null,
      intentFidelity: worldPlan.intentFidelity ? {
        score: worldPlan.intentFidelity.score,
        reasons: worldPlan.intentFidelity.reasons || [],
        residualFallbackNeeded: !!worldPlan.intentFidelity.residualFallbackNeeded,
      } : null,
      shapeCache: worldPlan.shapeCache ? {
        shapeKey: worldPlan.shapeCache.shapeKey,
        shapeSignature: worldPlan.shapeCache.shapeSignature,
        cacheHit: !!worldPlan.shapeCache.cacheHit,
        typedSignature: worldPlan.shapeCache.skeleton?.typedSignature || null,
      } : null,
      residualFallback: worldPlan.residualFallback || null,
      graphReduction: worldPlan.evidence?.graphReduction ? {
        shapeHash: worldPlan.evidence.graphReduction.shapeHash,
        shapeSignature: worldPlan.evidence.graphReduction.shapeSignature,
        cacheContext: worldPlan.evidence.graphReduction.cacheContext ? {
          reducerVersion: worldPlan.evidence.graphReduction.cacheContext.reducerVersion,
          traceHash: worldPlan.evidence.graphReduction.cacheContext.traceHash,
          conceptHash: worldPlan.evidence.graphReduction.cacheContext.conceptHash,
          hintHash: worldPlan.evidence.graphReduction.cacheContext.hintHash,
          contextHash: worldPlan.evidence.graphReduction.cacheContext.contextHash,
        } : null,
        cacheHit: !!worldPlan.evidence.graphReduction.cacheHit,
        coverage: worldPlan.evidence.graphReduction.coverage,
        reductionIds: (worldPlan.evidence.graphReduction.reductions || []).map((r) => r.id),
      } : null,
    },
    outcome: {
      accepted: decision?.kind === 'accept',
      validationKind: decision?.kind || null,
      qualityScore: quality?.score ?? null,
      qualityReasons: quality?.reasons || [],
      meshCount: Array.isArray(spec?.meshes) ? spec.meshes.length : 0,
      scatterCount: Array.isArray(spec?.scatters) ? spec.scatters.length : 0,
    },
  };
}

export function semanticRowsToJsonl(rows) {
  return rows.map((row) => stableStringify(row)).join('\n') + (rows.length ? '\n' : '');
}
