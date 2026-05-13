import { sha256HexJSON } from "../util/hash.js";

// AuditLog: append-only event log for deterministic replay.
//
// Every record uses nowIso (logical time) instead of wall-clock time.
// Hashed artifacts (CG, EG, policy, manifests) are recorded by hash
// so replay can verify it produced the same outputs.
export class AuditLog {
  constructor() {
    this.records = [];
  }

  append(record) {
    this.records.push(record);
  }

  // Record intent ingestion.
  recordIntent({ intentText, inputs, nowIso }) {
    this.append({
      kind: "intent",
      nowIso,
      intentText,
      intentTextHash: sha256HexJSON(intentText),
      inputs: (inputs || []).map((i) => ({
        inputId: i.inputId,
        hash: i.hash || sha256HexJSON(i)
      }))
    });
  }

  recordSituation({
    situationFrame,
    opportunities = [],
    activeOpportunity = null,
    intentSource = null,
    nowIso
  }) {
    const frame = situationFrame && typeof situationFrame === "object" ? situationFrame : {};
    const rows = Array.isArray(opportunities) ? opportunities : [];
    this.append({
      kind: "situation",
      nowIso,
      frameId: frame.frameId || null,
      frameHash: frame.frameHash || null,
      sourceMode: frame.sourceMode || null,
      intentSource: intentSource || null,
      localTime: frame.localTime || null,
      environmentHash: frame.environment ? sha256HexJSON(frame.environment) : null,
      contextStreamCount: Array.isArray(frame.contextStreams) ? frame.contextStreams.length : 0,
      opportunities: rows.slice(0, 8).map((row) => ({
        opportunityId: row.opportunityId || null,
        ruleRef: row.ruleRef || null,
        opportunityHash: row.opportunityHash || null,
        confidence: Number.isFinite(row.confidence) ? row.confidence : null,
        priority: Number.isFinite(row.priority) ? row.priority : null,
        microUxRole: row.microUxRole || null,
        interruptLevel: row.interruptLevel || null
      })),
      activeOpportunityId: activeOpportunity?.opportunityId || null
    });
  }

  // Record the environment snapshot needed for deterministic replay.
  recordEnvironment({ manifestHashes, policyHash, catalogHash, checkerInfo, rngSeed, nowIso }) {
    this.append({
      kind: "environment",
      nowIso,
      manifestHashes,
      policyHash,
      catalogHash: catalogHash || null,
      checker: checkerInfo,
      rngSeed: rngSeed ?? null
    });
  }

  // Record static prefiltering summaries (candidate pruning before model scoring).
  recordPrefilter({ stage, stats, nowIso }) {
    this.append({
      kind: "prefilter",
      nowIso,
      stage: stage || "unknown",
      stats: (stats && typeof stats === "object") ? stats : {}
    });
  }

  recordPrefill({ priors, nowIso }) {
    const p = priors && typeof priors === "object" ? priors : {};
    this.append({
      kind: "prefill",
      nowIso,
      priorsId: p.priorsId || null,
      selectedTemplateId: p.selectedTemplateId || null,
      provenance: p.provenance || null,
      // Keep this bounded: top-8 scores is enough for debugging without huge logs.
      candidates: Array.isArray(p.candidates) ? p.candidates.slice(0, 8) : []
    });
  }

  // Record SelectionPriors (retrieval/rerank provenance). This is the canonical selection record.
  recordSelection({ priors, nowIso }) {
    const p = priors && typeof priors === "object" ? priors : {};
    const cand = Array.isArray(p.candidates) ? p.candidates : [];
    this.append({
      kind: "selection",
      nowIso,
      priorsId: p.priorsId || null,
      intentTextHash: p.intentTextHash || null,
      catalog: p.catalog || null,
      embedding: p.embedding || null,
      // Bounded: keep top-16 for replay/debug without bloating logs.
      candidates: cand.slice(0, 16).map((c) => ({
        candidateId: c.candidateId,
        componentId: c.componentId,
        version: c.version,
        score: c.score,
        stage: c.stage || null,
        matchedParts: Array.isArray(c.matchedParts) ? c.matchedParts.slice(0, 16) : []
      })),
      provenance: p.provenance || null
    });
  }

  recordConceptGraph({ conceptGraph, nowIso }) {
    const g = conceptGraph && typeof conceptGraph === "object" ? conceptGraph : {};
    const nodes = Array.isArray(g.nodes) ? g.nodes : [];
    this.append({
      kind: "concept_graph",
      nowIso,
      schemaVersion: g.schemaVersion || null,
      rootConceptId: g.rootConceptId || null,
      graphHash: sha256HexJSON(g),
      nodeCount: nodes.length,
      edgeCount: Array.isArray(g.edges) ? g.edges.length : 0,
      requiredParts: Array.from(new Set(nodes.flatMap((node) => Array.isArray(node?.requiredParts) ? node.requiredParts : [])))
        .sort()
        .slice(0, 64),
      provenance: g.provenance || null
    });
  }

  recordExperienceGraph({ experienceGraph, nowIso }) {
    const g = experienceGraph && typeof experienceGraph === "object" ? experienceGraph : {};
    this.append({
      kind: "experience_graph",
      nowIso,
      schemaVersion: g.schemaVersion || null,
      graphHash: sha256HexJSON(g),
      firstLandmarkNodeId: g.firstLandmarkNodeId || null,
      discoveryPath: Array.isArray(g.discoveryPath) ? g.discoveryPath.slice(0, 32) : [],
      revealCount: Array.isArray(g.revealOnAction) ? g.revealOnAction.length : 0,
      motionBeatCount: Array.isArray(g.motionBeats) ? g.motionBeats.length : 0,
      primaryAffordances: Array.isArray(g.affordances)
        ? g.affordances.filter((row) => row?.primary).map((row) => row.nodeId).slice(0, 16)
        : []
    });
  }

  // Record typed IntentControls (pre-refine knobs/dials).
  recordIntentControls({ intentControls, nowIso }) {
    const c = intentControls && typeof intentControls === "object" ? intentControls : {};
    this.append({
      kind: "intent_controls",
      nowIso,
      schemaVersion: Number.isFinite(c.schemaVersion) ? Number(c.schemaVersion) : null,
      controls: (c.controls && typeof c.controls === "object") ? c.controls : {},
      controlModelId: c.controlModelId || null,
      controlModelHash: c.controlModelHash || null,
      promptHash: c.promptHash || null
    });
  }

  // Record theme selection output for deterministic style replay.
  recordTheme({ themeSelection, nowIso }) {
    const t = themeSelection && typeof themeSelection === "object" ? themeSelection : {};
    const selectedTheme = t.selectedTheme && typeof t.selectedTheme === "object" ? t.selectedTheme : {};
    this.append({
      kind: "theme",
      nowIso,
      schemaVersion: Number.isFinite(t.schemaVersion) ? Number(t.schemaVersion) : null,
      spaceId: t.spaceId || null,
      selectedThemeId: t.selectedThemeId || selectedTheme.themeId || null,
      selectionReason: t.selectionReason || null,
      model: t.model || null,
      spaceHash: t.spaceHash || null,
      outputHash: t.outputHash || null,
      selectedTheme: {
        themeId: selectedTheme.themeId || null,
        label: selectedTheme.label || null,
        axisValues: selectedTheme.axisValues || {},
        tokens: selectedTheme.tokens || {}
      },
      ranking: Array.isArray(t.ranking) ? t.ranking.slice(0, 16) : []
    });
  }

  // Record required EE+IPH IntentPosterior artifact.
  recordIntentPosterior({ intentPosterior, nowIso }) {
    const p = intentPosterior && typeof intentPosterior === "object" ? intentPosterior : {};
    this.append({
      kind: "intent_posterior",
      nowIso,
      posteriorId: p.posteriorId || null,
      intentTextHash: p.intentTextHash || null,
      atoms: Array.isArray(p.atoms) ? p.atoms.slice(0, 64) : [],
      controls: (p.controls && typeof p.controls === "object") ? p.controls : {},
      uncertainty: (p.uncertainty && typeof p.uncertainty === "object") ? p.uncertainty : {},
      capabilityRequirements: Array.isArray(p.capabilityRequirements) ? p.capabilityRequirements.slice(0, 64) : [],
      semanticFeatures: (p.semanticFeatures && typeof p.semanticFeatures === "object") ? p.semanticFeatures : null,
      embedding: p.embedding || null,
      provenance: p.provenance || null
    });
  }

  // Record canonical open-intent TaskContract artifact.
  recordTaskContract({ taskContract, readoutSet = null, nowIso }) {
    const t = taskContract && typeof taskContract === "object" ? taskContract : {};
    const provenance = t.provenance && typeof t.provenance === "object" ? t.provenance : {};
    this.append({
      kind: "task_contract",
      nowIso,
      contractId: t.contractId || null,
      goalHash: t.goal ? sha256HexJSON(String(t.goal)) : null,
      workflowArchetype: t.workflowArchetype || null,
      goalVerbs: Array.isArray(t.goalVerbs) ? t.goalVerbs.slice(0, 32) : [],
      objectTypes: Array.isArray(t.objectTypes) ? t.objectTypes.slice(0, 32) : [],
      requiredCaps: Array.isArray(t.requiredCaps) ? t.requiredCaps.slice(0, 64) : [],
      capabilityRefs: Array.isArray(t.capabilityRefs) ? t.capabilityRefs.slice(0, 64) : [],
      sourceExpectation: t.sourceExpectation || null,
      frameRefs: t.frameRefs || null,
      uncertainty: t.uncertainty || null,
      outputHash: provenance.outputHash || null,
      readoutSetHash: readoutSet?.outputHash || null,
      provenance
    });
  }

  // Record synthesis mixer stage (seed policy/hash + admitted/rejected summary).
  recordSynthesis({ synthesis, nowIso }) {
    const s = synthesis && typeof synthesis === "object" ? synthesis : {};
    this.append({
      kind: "synthesis",
      nowIso,
      schemaVersion: Number.isFinite(s.schemaVersion) ? Number(s.schemaVersion) : 1,
      seedSetHash: s.seedSetHash || null,
      seedPolicy: s.seedPolicy || null,
      seedPolicyHash: s.seedPolicyHash || null,
      proposalSetHash: s.proposalSetHash || null,
      admittedCount: Number.isFinite(s.admittedCount) ? Number(s.admittedCount) : 0,
      rejectedCount: Number.isFinite(s.rejectedCount) ? Number(s.rejectedCount) : 0,
      admittedCandidates: Array.isArray(s.admittedCandidates) ? s.admittedCandidates.slice(0, 32) : [],
      rejectedCandidates: Array.isArray(s.rejectedCandidates) ? s.rejectedCandidates.slice(0, 32) : [],
      mixerProvenance: s.mixerProvenance || null
    });
  }

  // Record a refine step (CGDeltaFrame). Optional sampling for large sequences.
  recordRefineStep({
    step,
    energy,
    violations,
    projectionHash,
    nowIso,
    energyBreakdown = null,
    synthDeltas = null
  }) {
    this.append({
      kind: "refine_step",
      nowIso,
      step,
      energy,
      violations,
      projectionHash,
      ...(energyBreakdown && typeof energyBreakdown === "object"
        ? { energyBreakdown }
        : {}),
      ...(Array.isArray(synthDeltas) ? { synthDeltas } : {})
    });
  }

  // Record UI composition stage output.
  recordUICompose({ uiGraphs, composerModelId, nowIso }) {
    const graphs = Array.isArray(uiGraphs) ? uiGraphs : [];
    this.append({
      kind: "ui_compose",
      nowIso,
      composerModelId: composerModelId || null,
      uiGraphCount: graphs.length,
      uiGraphIds: graphs.slice(0, 32).map(g => ({
        uiGraphId: g.uiGraphId || null,
        cgNodeId: g.cgNodeId || null,
        templateId: g.provenance?.templateId || null
      }))
    });
  }

  recordRun({
    runId,
    sessionId = null,
    revision = null,
    coldStartMs = null,
    t0ReuseHit = null,
    laneCompletion = null,
    commitMs = null,
    dispatchMs = null,
    startupTimings = null,
    commitTier = null,
    commitMode = null,
    nowIso
  }) {
    this.append({
      kind: "run_telemetry",
      nowIso,
      runId: runId || null,
      sessionId: sessionId || null,
      revision: Number.isInteger(revision) ? revision : null,
      coldStartMs: normalizeMs(coldStartMs),
      t0ReuseHit: typeof t0ReuseHit === "boolean" ? t0ReuseHit : null,
      laneCompletion: normalizeLaneCompletion(laneCompletion),
      commitMs: normalizeMs(commitMs),
      dispatchMs: normalizeMs(dispatchMs),
      startupTimings: normalizeStartupTimings(startupTimings),
      commitTier: commitTier || null,
      commitMode: commitMode || null
    });
  }

  recentRuns(limit = 10) {
    const n = Math.max(1, Math.min(100, Math.floor(Number(limit) || 10)));
    return this.records.filter((r) => r?.kind === "run_telemetry").slice(-n);
  }

  // Record freeze/commit with the committed CG hash.
  recordFreeze({ cgHash, freezeReason, nowIso }) {
    this.append({
      kind: "freeze",
      nowIso,
      cgHash,
      freezeReason
    });
  }

  // Record check result (accept or reject).
  recordCheck({ decision, egHash, receiptOrTraceHash, nowIso, attempt = null }) {
    this.append({
      kind: "check",
      nowIso,
      decision,
      egHash,
      receiptOrTraceHash,
      ...(Number.isFinite(attempt) ? { attempt: Math.max(0, Math.floor(attempt)) } : {})
    });
  }

  // Record deterministic trace-guided repair between check attempts.
  recordRepair({ nowIso, attempt, beforeCgHash, afterCgHash, beforeEgHash, repairs }) {
    this.append({
      kind: "repair",
      nowIso,
      attempt: Math.max(0, Math.floor(Number(attempt) || 0)),
      beforeCgHash: beforeCgHash || null,
      afterCgHash: afterCgHash || null,
      beforeEgHash: beforeEgHash || null,
      repairs: Array.isArray(repairs)
        ? repairs.map((r) => ({
          effectId: r.effectId || null,
          code: r.code || null,
          action: r.action || null
        }))
        : []
    });
  }

  // Record effect dispatch outcomes.
  recordDispatch({ outcomes, nowIso }) {
    this.append({
      kind: "dispatch",
      nowIso,
      outcomes: outcomes.map((o) => ({
        effectId: o.effectId,
        type: o.type,
        ok: o.ok
      }))
    });
  }

  // Record fixture response hashes for mocked Net.Fetch (replay needs these).
  recordFixtureResponses({ fixtures, nowIso }) {
    this.append({
      kind: "fixture_responses",
      nowIso,
      fixtures: fixtures.map((f) => ({
        effectId: f.effectId,
        responseHash: f.responseHash
      }))
    });
  }

  // Export the full log segment for replay.
  export() {
    return { version: "audit.v0", records: this.records };
  }

  // Compute hash of the entire log segment.
  hash() {
    return sha256HexJSON(this.records);
  }
}

function normalizeMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Number(n.toFixed(3));
}

function normalizeLaneCompletion(value) {
  if (!value || typeof value !== "object") return null;
  return {
    readiness: typeof value.readiness === "string" ? value.readiness : null,
    completed: typeof value.completed === "boolean" ? value.completed : null,
    ratio: Number.isFinite(Number(value.ratio)) ? Number(Number(value.ratio).toFixed(4)) : null,
    lastErrorStage: typeof value.lastErrorStage === "string" ? value.lastErrorStage : null
  };
}

function normalizeStartupTimings(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 32).map((row) => ({
    step: typeof row?.step === "string" ? row.step : "unknown",
    durationMs: normalizeMs(row?.durationMs),
    status: typeof row?.status === "string" ? row.status : "unknown",
    error: typeof row?.error === "string" ? row.error.slice(0, 240) : null
  }));
}
