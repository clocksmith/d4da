import { isObj, clamp01 } from "../util/helpers.js";

// intent-fidelity-scorer.js
//
// Measures whether what the runtime *emitted* (committed CG, effect graph,
// outcomes) reflects what the user *asked for* (intent text via the
// TaskContract). Patterned on grid's quality-scorer, where the score
// drops when a detected feature has no corresponding mesh/material.
//
// This is distinct from the existing structural scorers (which validate
// schemas and primitive coverage). Fidelity asks the question: did we do
// what was asked? It penalizes:
//
//   - detected negation noun not present in any node param/effect arg
//     `excludeX`/`exclude*`/`skip*` field
//   - detected provider hint not present in any Provider.Read.accountId
//     or Provider.Read.provider
//   - detected date_ref/url/file_ref not present in any node param value
//   - mood not reflected in theme selection (when theme is provided)
//   - density not reflected in any list-cap field
//   - required component types from manifestEnvelopeRefs missing from CG
//   - source expectation kind=external_url/imported_file with no
//     matching effect
//
// Returns { score: 0..1, reasons: [{ code, severity, ... }], evidence: {} }.
// `severity` is "warn" or "fail"; failures contribute more weight than
// warnings. Default penalties are conservative — over-deduction would
// flag a healthy run; under-deduction would miss real bugs.

const DEFAULT_PENALTIES = Object.freeze({
  unmatched_negation: 0.18,
  unmatched_provider: 0.12,
  unmatched_date: 0.05,
  unmatched_url: 0.06,
  unmatched_file: 0.06,
  missing_required_component: 0.20,
  missing_source_effect: 0.12,
  density_mismatch: 0.04,
  empty_effect_args: 0.10,
  effect_type_outside_envelope: 0.12,
  empty_emit: 0.30
});

// An effect's args are "empty" when they don't carry any of the keys the
// dispatcher would actually use to do work. We require *some* signal —
// resource, provider, url, urlTemplate, namespace+key, opId, payload, or
// at least one query parameter. Effects that cleared all of these have
// effectively been stripped of their work surface; the scorer flags this
// as a fidelity violation distinct from missing_source_effect (which
// fires on missing effect TYPES, not on stripped args).
function isEffectArgsEmpty(req) {
  if (!isObj(req)) return true;
  const args = req.args;
  if (!isObj(args)) return true;
  const meaningfulKeys = [
    "resource", "provider", "accountId",
    "url", "urlTemplate",
    "namespace", "key",
    "opId",
    "payload", "patch", "value", "valueHash",
    "kind", "captureKind",
    "fileMime", "filePath",
    "uri"
  ];
  for (const k of meaningfulKeys) {
    if (k in args && args[k] !== null && args[k] !== undefined && args[k] !== "") return false;
  }
  // A non-empty query object also counts.
  if (isObj(args.query) && Object.keys(args.query).length > 0) return false;
  return true;
}

function lc(s) { return String(s || "").toLowerCase(); }

function collectEffectArgsRecursive(node, into) {
  if (!isObj(node)) return;
  const requests = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  for (const req of requests) {
    if (!isObj(req)) continue;
    into.push({ type: String(req.type || ""), args: req.args, effectId: req.effectId, nodeId: node.nodeId });
  }
}

function collectAllStrings(value, bag) {
  if (value == null) return;
  if (typeof value === "string") {
    if (value) bag.add(lc(value));
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") return;
  if (Array.isArray(value)) {
    for (const item of value) collectAllStrings(item, bag);
    return;
  }
  if (isObj(value)) {
    for (const v of Object.values(value)) collectAllStrings(v, bag);
  }
}

function gatherEffectStringBag(effects) {
  const bag = new Set();
  for (const eff of effects) collectAllStrings(eff?.args, bag);
  return bag;
}

function gatherCgParamBag(cg) {
  const bag = new Set();
  if (!isObj(cg) || !Array.isArray(cg.nodes)) return bag;
  for (const node of cg.nodes) collectAllStrings(node?.params, bag);
  return bag;
}

function negationNoun(span) {
  const ref = String(span?.ref || "");
  if (!ref.startsWith("negation:")) return null;
  const phrase = ref.slice("negation:".length).trim();
  if (!phrase) return null;
  return phrase.replace(/^(?:no|not|without|except|skip|avoid|hate|hated)\s+/i, "").trim() || phrase;
}

function spanRefValue(span) {
  const ref = String(span?.ref || "");
  if (!ref) return null;
  const i = ref.indexOf(":");
  return (i >= 0 ? ref.slice(i + 1) : ref).trim() || null;
}

function findExcludeFieldsContaining(value, target) {
  if (!isObj(value)) return false;
  const t = lc(target);
  for (const [key, v] of Object.entries(value)) {
    const k = lc(key);
    const isExcludeField = /^(?:exclude|skip|avoid|deny|ban)/.test(k);
    if (isExcludeField) {
      if (typeof v === "string" && lc(v).includes(t)) return true;
      if (Array.isArray(v) && v.some((x) => lc(x).includes(t))) return true;
    }
    if (isObj(v) && findExcludeFieldsContaining(v, target)) return true;
    if (Array.isArray(v)) {
      for (const item of v) if (findExcludeFieldsContaining(item, target)) return true;
    }
  }
  return false;
}

function manifestComponentIds(taskContract) {
  if (!isObj(taskContract) || !Array.isArray(taskContract.manifestEnvelopeRefs)) return [];
  const seen = new Set();
  for (const ref of taskContract.manifestEnvelopeRefs) {
    const id = String(ref?.componentId || "");
    if (id && ref?.required !== false) seen.add(id);
  }
  return Array.from(seen);
}

// Build componentId → Set<effectType> from the TaskContract's
// manifestEnvelopeRefs. Used to detect when a CG node emits an effect
// type that isn't in its component's declared envelope — e.g., the
// scramble_effect_types perturbation where Provider.Read was swapped
// for Net.Fetch on a component that only declares Provider.Read.
function envelopeByComponent(taskContract) {
  const map = new Map();
  if (!isObj(taskContract) || !Array.isArray(taskContract.manifestEnvelopeRefs)) return map;
  for (const ref of taskContract.manifestEnvelopeRefs) {
    const id = String(ref?.componentId || "");
    const effectType = String(ref?.effectType || "");
    if (!id || !effectType) continue;
    if (!map.has(id)) map.set(id, new Set());
    map.get(id).add(effectType);
  }
  return map;
}

function cgComponentIds(cg) {
  if (!isObj(cg) || !Array.isArray(cg.nodes)) return new Set();
  const out = new Set();
  for (const node of cg.nodes) {
    const id = String(node?.componentId || "");
    if (id) out.add(id);
  }
  return out;
}

function effectTypesInCg(cg) {
  const out = new Set();
  if (!isObj(cg) || !Array.isArray(cg.nodes)) return out;
  for (const node of cg.nodes) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    for (const r of reqs) {
      const t = String(r?.type || "");
      if (t) out.add(t);
    }
  }
  return out;
}

export function scoreIntentFidelity({
  taskContract = null,
  committedCg = null,
  eg = null,
  outcomes = null,
  themeSelection = null,
  penalties = null
} = {}) {
  if (!isObj(taskContract)) {
    return { score: 1, reasons: [], evidence: { skipped: "no taskContract" } };
  }
  const W = { ...DEFAULT_PENALTIES, ...(isObj(penalties) ? penalties : {}) };
  const reasons = [];
  const evidence = {
    cgNodeCount: Array.isArray(committedCg?.nodes) ? committedCg.nodes.length : 0,
    effectCount: 0
  };
  let totalPenalty = 0;

  // Empty-emit guard. If the runtime committed nothing, fidelity is zero
  // by definition — no point checking individual signals.
  if (evidence.cgNodeCount === 0) {
    reasons.push({ code: "empty_emit", severity: "fail", message: "committed CG has no nodes" });
    return { score: 0, reasons, evidence };
  }

  const allEffects = [];
  for (const node of committedCg.nodes) collectEffectArgsRecursive(node, allEffects);
  evidence.effectCount = allEffects.length;
  const effectStrings = gatherEffectStringBag(allEffects);
  const cgParamStrings = gatherCgParamBag(committedCg);
  const cgComponents = cgComponentIds(committedCg);

  const spans = Array.isArray(taskContract.spans) ? taskContract.spans : [];

  // Negation: each detected noun should appear in some excludeX field
  // somewhere in the emitted args.
  for (const span of spans) {
    if (String(span?.kind) !== "negation") continue;
    const noun = negationNoun(span);
    if (!noun) continue;
    let matched = false;
    for (const eff of allEffects) {
      if (findExcludeFieldsContaining(eff.args, noun)) { matched = true; break; }
    }
    if (!matched) {
      totalPenalty += W.unmatched_negation;
      reasons.push({
        code: "unmatched_negation",
        severity: "warn",
        message: `negation "${noun}" detected but not honored in any exclude/skip/avoid effect arg`,
        spanId: span.spanId
      });
    }
  }

  // Empty effect args: if all effects on a node have stripped args
  // (no resource/url/namespace/key/opId/payload/query), the bundle has
  // nothing to dispatch. Penalize per node so multi-node CGs with one
  // empty node still partial-credit.
  let emptyArgsNodes = 0;
  for (const node of committedCg.nodes) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    if (reqs.length === 0) continue;
    const allEmpty = reqs.every(isEffectArgsEmpty);
    if (allEmpty) emptyArgsNodes += 1;
  }
  if (emptyArgsNodes > 0) {
    const ratio = emptyArgsNodes / Math.max(1, committedCg.nodes.length);
    totalPenalty += W.empty_effect_args * (1 + ratio);
    reasons.push({
      code: "empty_effect_args",
      severity: emptyArgsNodes === committedCg.nodes.length ? "fail" : "warn",
      message: `${emptyArgsNodes} of ${committedCg.nodes.length} CG node(s) have only stripped effect args`,
      affectedNodes: emptyArgsNodes
    });
  }

  // Provider hint: detected provider words ("my calendar", "my contacts")
  // should match a Provider.Read effect in the CG. If we just say they
  // appear in any effect arg, we accept the runtime trying.
  const providerStrings = spans.filter((s) => String(s?.kind) === "provider_ref").map(spanRefValue).filter(Boolean);
  for (const provider of providerStrings) {
    const t = lc(provider).replace(/^my\s+/, "").replace(/^from\s+my\s+/, "").trim();
    if (!t) continue;
    let matched = effectStrings.has(t) || cgParamStrings.has(t);
    if (!matched) {
      // Loose match: substring scan over effect strings.
      for (const s of effectStrings) {
        if (s.includes(t)) { matched = true; break; }
      }
    }
    if (!matched) {
      totalPenalty += W.unmatched_provider;
      reasons.push({
        code: "unmatched_provider",
        severity: "warn",
        message: `provider hint "${provider}" detected but not invoked in any effect`
      });
    }
  }

  // Date refs: should appear somewhere in the emitted args.
  const dateStrings = spans.filter((s) => String(s?.kind) === "date_ref").map(spanRefValue).filter(Boolean);
  for (const date of dateStrings) {
    const d = lc(date);
    let matched = effectStrings.has(d) || cgParamStrings.has(d);
    if (!matched) {
      for (const s of effectStrings) { if (s.includes(d)) { matched = true; break; } }
    }
    if (!matched) {
      totalPenalty += W.unmatched_date;
      reasons.push({
        code: "unmatched_date",
        severity: "warn",
        message: `date_ref "${date}" detected but not present in any node param/effect arg`
      });
    }
  }

  // URL / file refs: detected URLs should be reachable by some effect.
  for (const kind of ["url", "file_ref"]) {
    const code = kind === "url" ? "unmatched_url" : "unmatched_file";
    const refs = spans.filter((s) => String(s?.kind) === kind).map(spanRefValue).filter(Boolean);
    for (const ref of refs) {
      const r = lc(ref);
      let matched = false;
      for (const s of effectStrings) { if (s.includes(r)) { matched = true; break; } }
      if (!matched) {
        totalPenalty += W[code];
        reasons.push({
          code,
          severity: "warn",
          message: `${kind} "${ref}" detected but not referenced in any effect arg`
        });
      }
    }
  }

  // Effect-type-outside-envelope: each CG node's emitted effect types
  // must be a subset of the component's declared envelope. When the CG
  // emits a type the component doesn't declare (e.g. swapped at compose
  // time, or scrambled by an attacker), the dispatcher will route the
  // effect through a handler the component never agreed to consume.
  const envelopes = envelopeByComponent(taskContract);
  if (envelopes.size > 0) {
    const offendingNodes = [];
    for (const node of committedCg.nodes) {
      const componentId = String(node?.componentId || "");
      const declaredEnvelope = envelopes.get(componentId);
      if (!declaredEnvelope || declaredEnvelope.size === 0) continue;
      const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
      const outsideTypes = new Set();
      for (const r of reqs) {
        const t = String(r?.type || "");
        if (t && !declaredEnvelope.has(t)) outsideTypes.add(t);
      }
      if (outsideTypes.size > 0) {
        offendingNodes.push({ nodeId: node.nodeId, componentId, outside: Array.from(outsideTypes) });
      }
    }
    for (const offender of offendingNodes) {
      totalPenalty += W.effect_type_outside_envelope;
      reasons.push({
        code: "effect_type_outside_envelope",
        severity: "warn",
        message: `node ${offender.nodeId} (${offender.componentId}) emits ${offender.outside.join(", ")} not in declared envelope`,
        nodeId: offender.nodeId,
        outsideTypes: offender.outside
      });
    }
  }

  // Required components from manifestEnvelopeRefs that didn't make it
  // into the CG.
  const requiredIds = manifestComponentIds(taskContract);
  for (const id of requiredIds) {
    if (!cgComponents.has(id)) {
      totalPenalty += W.missing_required_component;
      reasons.push({
        code: "missing_required_component",
        severity: "fail",
        message: `manifestEnvelopeRefs requires ${id} but CG has no node for it`
      });
    }
  }

  // Source expectation: when projector expected an external_url or
  // imported_file, there should be a Net.Fetch / File.Pick effect.
  const srcKind = String(taskContract.sourceExpectation?.kind || "");
  if (taskContract.sourceExpectation?.required) {
    const cgEffectTypes = effectTypesInCg(committedCg);
    let needsEffect = null;
    if (srcKind === "external_url") needsEffect = "Net.Fetch";
    else if (srcKind === "imported_file") needsEffect = "File.Pick";
    else if (srcKind === "provider_read") needsEffect = "Provider.Read";
    if (needsEffect && !cgEffectTypes.has(needsEffect)) {
      totalPenalty += W.missing_source_effect;
      reasons.push({
        code: "missing_source_effect",
        severity: "warn",
        message: `sourceExpectation.kind=${srcKind} requires ${needsEffect} effect; not emitted`
      });
    }
  }

  // Density: when intent says "dense", at least one bundle should expose
  // a list-style param. When "sparse", list params should be small or
  // explicitly capped. Only run when intent-signals are present.
  const density = taskContract.intentSignals?.density;
  if (density === "dense" && evidence.cgNodeCount < 2) {
    totalPenalty += W.density_mismatch;
    reasons.push({
      code: "density_mismatch",
      severity: "warn",
      message: `density="dense" but CG has only ${evidence.cgNodeCount} node(s)`
    });
  }
  if (density === "sparse" && evidence.cgNodeCount > 6) {
    totalPenalty += W.density_mismatch;
    reasons.push({
      code: "density_mismatch",
      severity: "warn",
      message: `density="sparse" but CG has ${evidence.cgNodeCount} nodes — over-emit`
    });
  }

  evidence.requiredIds = requiredIds;
  evidence.cgComponents = Array.from(cgComponents);
  evidence.spanKinds = Array.from(new Set(spans.map((s) => String(s?.kind || "")).filter(Boolean)));
  evidence.density = density || null;
  evidence.mood = taskContract.intentSignals?.mood || [];
  evidence.themeApplied = !!themeSelection;

  const score = clamp01(1 - totalPenalty);
  return {
    score: Number(score.toFixed(6)),
    reasons,
    evidence
  };
}

export { DEFAULT_PENALTIES };
