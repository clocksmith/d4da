import { sha256HexJSON } from "../util/hash.js";
import { isObj, toFinite } from "../util/helpers.js";

function clamp01(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function safeObj(value) {
  return isObj(value) ? value : {};
}

function normalizeHash(value, fallbackMaterial = null) {
  if (typeof value === "string" && value) {
    return { alg: "sha256", hex: String(value) };
  }
  if (isObj(value) && typeof value.hex === "string" && value.hex) {
    return { alg: "sha256", hex: String(value.hex) };
  }
  if (fallbackMaterial != null) {
    return { alg: "sha256", hex: sha256HexJSON(fallbackMaterial) };
  }
  return null;
}

function normalizeCssTokens(tokens) {
  const src = safeObj(tokens);
  const out = {};
  for (const [key, raw] of Object.entries(src)) {
    const k = String(key || "").trim();
    if (!/^--[a-z0-9_-]+$/i.test(k)) continue;
    const value = String(raw == null ? "" : raw).trim();
    if (!value) continue;
    out[k] = value;
  }
  return out;
}

function normalizeAxes(rawAxes) {
  if (!Array.isArray(rawAxes) || !rawAxes.length) {
    throw new Error("theme-selector: themeSpace.axes[] required");
  }
  const out = [];
  const seen = new Set();
  for (const row of rawAxes) {
    const axisId = String(row?.axisId || "").trim();
    if (!axisId) continue;
    if (seen.has(axisId)) {
      throw new Error(`theme-selector: duplicate axisId "${axisId}"`);
    }
    seen.add(axisId);
    const min = Number.isFinite(row?.min) ? Number(row.min) : 0;
    const max = Number.isFinite(row?.max) ? Number(row.max) : 1;
    if (!(max > min)) {
      throw new Error(`theme-selector: axis "${axisId}" requires max > min`);
    }
    const defNorm = clamp01(row?.defaultValue, 0.5);
    out.push({
      axisId,
      min,
      max,
      defaultValue: min + ((max - min) * defNorm)
    });
  }
  if (!out.length) throw new Error("theme-selector: no valid axes found");
  return out;
}

function axisIdList(axes) {
  return axes.map((a) => a.axisId);
}

function normalizeAxisValues(raw, axes) {
  const src = safeObj(raw);
  const out = {};
  for (const axis of axes) {
    const n = clamp01(src[axis.axisId], NaN);
    const mapped = Number.isFinite(n)
      ? axis.min + ((axis.max - axis.min) * n)
      : axis.defaultValue;
    out[axis.axisId] = Number(mapped.toFixed(6));
  }
  return out;
}

function normalizeThemes(rawThemes, axes) {
  if (!Array.isArray(rawThemes) || !rawThemes.length) {
    throw new Error("theme-selector: themeSpace.themes[] required");
  }
  const out = [];
  const seen = new Set();
  for (const row of rawThemes) {
    const themeId = String(row?.themeId || "").trim();
    if (!themeId) continue;
    if (seen.has(themeId)) {
      throw new Error(`theme-selector: duplicate themeId "${themeId}"`);
    }
    seen.add(themeId);
    const axisValues = normalizeAxisValues(row?.axisValues, axes);
    const tokens = normalizeCssTokens(row?.tokens);
    if (!Object.keys(tokens).length) {
      throw new Error(`theme-selector: theme "${themeId}" must include at least one CSS token`);
    }
    out.push({
      themeId,
      label: String(row?.label || themeId),
      axisValues,
      tokens,
      notes: String(row?.notes || "")
    });
  }
  if (!out.length) throw new Error("theme-selector: no valid themes found");
  return out;
}

function normalizeDefaults(rawDefaults, axes, themes) {
  const defaults = safeObj(rawDefaults);
  const axisDefaults = {};
  const weightDefaults = {};
  const preferenceDefaults = safeObj(defaults.preferences);
  const prefTargets = safeObj(preferenceDefaults.targets);
  const prefWeights = safeObj(preferenceDefaults.weights);
  for (const axis of axes) {
    const mappedDefault = axis.defaultValue;
    const targetNorm = clamp01(prefTargets[axis.axisId], NaN);
    const resolvedTarget = Number.isFinite(targetNorm)
      ? axis.min + ((axis.max - axis.min) * targetNorm)
      : mappedDefault;
    axisDefaults[axis.axisId] = Number(resolvedTarget.toFixed(6));
    weightDefaults[axis.axisId] = Number(clamp01(prefWeights[axis.axisId], 1).toFixed(6));
  }

  const defaultThemeIdRaw = String(defaults.themeId || "").trim();
  const defaultThemeId = themes.some((t) => t.themeId === defaultThemeIdRaw)
    ? defaultThemeIdRaw
    : themes[0].themeId;

  return {
    themeId: defaultThemeId,
    preferences: {
      targets: axisDefaults,
      weights: weightDefaults
    }
  };
}

function normalizeSelectorModel(rawModel) {
  const model = safeObj(rawModel);
  const modelType = String(model.modelType || "theme-selector-linear");
  if (modelType !== "theme-selector-linear") {
    throw new Error(`theme-selector: unsupported selector modelType "${modelType}"`);
  }
  const modelId = String(model.modelId || "").trim();
  if (!modelId) throw new Error("theme-selector: selectorModel.modelId required");
  const featureIds = Array.isArray(model.featureIds) ? model.featureIds.map((x) => String(x || "")) : [];
  if (!featureIds.length) throw new Error("theme-selector: selectorModel.featureIds[] required");
  const weights = Array.isArray(model.weights) ? model.weights.map((x) => Number(x)) : [];
  if (weights.length !== featureIds.length) {
    throw new Error("theme-selector: selectorModel.weights length must match featureIds length");
  }
  for (let i = 0; i < weights.length; i++) {
    if (!Number.isFinite(weights[i])) {
      throw new Error(`theme-selector: selectorModel.weights[${i}] must be finite`);
    }
  }
  return {
    modelType,
    modelId,
    featureIds,
    weights,
    bias: toFinite(model.bias, 0),
    temperature: Math.max(0.01, Math.min(4, toFinite(model.temperature, 1))),
    modelHash: normalizeHash(model.modelHash, {
      modelType,
      modelId,
      featureIds,
      weights,
      bias: toFinite(model.bias, 0),
      temperature: Math.max(0.01, Math.min(4, toFinite(model.temperature, 1)))
    })
  };
}

export function normalizeThemeSpace(themeSpace) {
  if (!isObj(themeSpace)) throw new Error("theme-selector: themeSpace object required");
  const schemaVersion = Number(themeSpace.schemaVersion);
  if (schemaVersion !== 1) {
    throw new Error(`theme-selector: schemaVersion=1 required (got ${themeSpace.schemaVersion ?? "missing"})`);
  }
  const spaceId = String(themeSpace.spaceId || "").trim();
  if (!spaceId) throw new Error("theme-selector: themeSpace.spaceId required");

  const axes = normalizeAxes(themeSpace.axes);
  const themes = normalizeThemes(themeSpace.themes, axes);
  const defaults = normalizeDefaults(themeSpace.defaults, axes, themes);
  const selectorModel = normalizeSelectorModel(themeSpace.selectorModel);

  return {
    schemaVersion: 1,
    spaceId,
    createdAt: String(themeSpace.createdAt || ""),
    axes,
    themes,
    defaults,
    selectorModel,
    spaceHash: normalizeHash(themeSpace.spaceHash, {
      schemaVersion: 1,
      spaceId,
      axes,
      themes,
      defaults,
      selectorModel
    })
  };
}

function normalizeLayoutBias(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "focus" || raw === "pipeline" || raw === "balanced") return raw;
  return "balanced";
}

function normalizeTone(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "neutral" || raw === "assistive" || raw === "expressive") return raw;
  return "neutral";
}

function normalizeInteractionLevel(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "low" || raw === "high" || raw === "medium") return raw;
  return "medium";
}

function normalizeRiskStrictness(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "relaxed" || raw === "strict" || raw === "balanced") return raw;
  return "balanced";
}

function controlsSummary(intentControls) {
  const controls = safeObj(intentControls?.controls);
  return {
    density: clamp01(controls.density, 0.5),
    latencyNorm: clamp01(toFinite(controls.latencyBudgetMs, 900) / 3000, 0.3),
    layoutBias: normalizeLayoutBias(controls.layoutBias),
    tone: normalizeTone(controls.tone),
    interactionLevel: normalizeInteractionLevel(controls.interactionLevel),
    riskStrictness: normalizeRiskStrictness(controls.riskStrictness)
  };
}

function computeIntentAxisTargets({ controls, axes }) {
  const out = {};
  const byAxisId = new Map(axes.map((a) => [a.axisId, a]));
  const layout = controls.layoutBias;
  const tone = controls.tone;
  const interaction = controls.interactionLevel;
  const risk = controls.riskStrictness;

  for (const axis of axes) {
    const axisId = axis.axisId;
    let target = axis.defaultValue;
    if (axisId === "density") {
      target = controls.density;
      if (layout === "pipeline") target = Math.max(target, 0.72);
      if (layout === "focus") target = Math.min(target, 0.42);
      if (controls.latencyNorm >= 0.5) target = Math.min(target, 0.48);
    } else if (axisId === "contrast") {
      target = risk === "strict" ? 0.88 : (risk === "balanced" ? 0.66 : 0.45);
    } else if (axisId === "motion") {
      target = interaction === "high" ? 0.72 : (interaction === "medium" ? 0.48 : 0.2);
      if (risk === "strict") target = Math.min(target, 0.35);
    } else if (axisId === "expressiveness") {
      target = tone === "expressive" ? 0.9 : (tone === "assistive" ? 0.45 : 0.22);
    } else if (axisId === "warmth") {
      target = tone === "expressive" ? 0.72 : (tone === "assistive" ? 0.58 : 0.42);
    } else if (axisId === "roundness") {
      target = layout === "focus" ? 0.52 : (layout === "pipeline" ? 0.22 : 0.66);
    }
    const n = clamp01(target, 0.5);
    out[axisId] = Number(n.toFixed(6));
  }

  // Drop targets for unknown axes only after explicit normalization.
  for (const axisId of Array.from(Object.keys(out))) {
    if (!byAxisId.has(axisId)) delete out[axisId];
  }
  return out;
}

function normalizeThemePreferencesInput({ rawPreferences, defaults, axes }) {
  const src = safeObj(rawPreferences);
  const directTargets = {};
  for (const axis of axes) {
    if (src[axis.axisId] != null) directTargets[axis.axisId] = src[axis.axisId];
  }

  const targetSrc = { ...directTargets, ...safeObj(src.targets) };
  const weightSrc = safeObj(src.weights);

  const targets = {};
  const weights = {};
  for (const axis of axes) {
    const axisId = axis.axisId;
    const fallbackTarget = defaults.preferences.targets[axisId];
    const fallbackWeight = defaults.preferences.weights[axisId];
    const t = clamp01(targetSrc[axisId], NaN);
    const w = clamp01(weightSrc[axisId], NaN);
    targets[axisId] = Number((Number.isFinite(t) ? t : fallbackTarget).toFixed(6));
    weights[axisId] = Number((Number.isFinite(w) ? w : fallbackWeight).toFixed(6));
  }

  const overrideThemeId = String(src.overrideThemeId || src.themeId || "").trim();
  return {
    schemaVersion: 1,
    targets,
    weights,
    ...(overrideThemeId ? { overrideThemeId } : {})
  };
}

function buildFeatureMap({ controls, preferences, intentTargets, theme }) {
  const out = {};
  out["control.density"] = controls.density;
  out["control.latency_norm"] = controls.latencyNorm;
  out["control.layout_focus"] = controls.layoutBias === "focus" ? 1 : 0;
  out["control.layout_balanced"] = controls.layoutBias === "balanced" ? 1 : 0;
  out["control.layout_pipeline"] = controls.layoutBias === "pipeline" ? 1 : 0;
  out["control.tone_neutral"] = controls.tone === "neutral" ? 1 : 0;
  out["control.tone_assistive"] = controls.tone === "assistive" ? 1 : 0;
  out["control.tone_expressive"] = controls.tone === "expressive" ? 1 : 0;
  out["control.interaction_low"] = controls.interactionLevel === "low" ? 1 : 0;
  out["control.interaction_medium"] = controls.interactionLevel === "medium" ? 1 : 0;
  out["control.interaction_high"] = controls.interactionLevel === "high" ? 1 : 0;
  out["control.risk_relaxed"] = controls.riskStrictness === "relaxed" ? 1 : 0;
  out["control.risk_balanced"] = controls.riskStrictness === "balanced" ? 1 : 0;
  out["control.risk_strict"] = controls.riskStrictness === "strict" ? 1 : 0;

  let prefWeightSum = 0;
  let prefWeightedMatchSum = 0;
  let intentMatchSum = 0;
  let axisCount = 0;

  for (const [axisId, themeValueRaw] of Object.entries(theme.axisValues)) {
    const themeValue = clamp01(themeValueRaw, 0.5);
    const prefTarget = clamp01(preferences.targets[axisId], 0.5);
    const prefWeight = clamp01(preferences.weights[axisId], 1);
    const intentTarget = clamp01(intentTargets[axisId], 0.5);

    const prefDelta = Math.abs(themeValue - prefTarget);
    const prefMatch = 1 - prefDelta;
    const intentDelta = Math.abs(themeValue - intentTarget);
    const intentMatch = 1 - intentDelta;

    out[`theme.axis.${axisId}`] = Number(themeValue.toFixed(6));
    out[`pref.target.${axisId}`] = Number(prefTarget.toFixed(6));
    out[`pref.weight.${axisId}`] = Number(prefWeight.toFixed(6));
    out[`pref.delta.${axisId}`] = Number(prefDelta.toFixed(6));
    out[`pref.match.${axisId}`] = Number(prefMatch.toFixed(6));
    out[`intent.target.${axisId}`] = Number(intentTarget.toFixed(6));
    out[`intent.delta.${axisId}`] = Number(intentDelta.toFixed(6));
    out[`intent.match.${axisId}`] = Number(intentMatch.toFixed(6));
    out[`pref.weighted_match.${axisId}`] = Number((prefWeight * prefMatch).toFixed(6));

    prefWeightSum += prefWeight;
    prefWeightedMatchSum += prefWeight * prefMatch;
    intentMatchSum += intentMatch;
    axisCount += 1;
  }

  out["pref.weight_sum"] = Number(prefWeightSum.toFixed(6));
  out["pref.weighted_match_mean"] = Number(
    (prefWeightSum > 0 ? (prefWeightedMatchSum / prefWeightSum) : 0).toFixed(6)
  );
  out["intent.match_mean"] = Number((axisCount > 0 ? (intentMatchSum / axisCount) : 0).toFixed(6));
  out["axis.count_norm"] = Number(clamp01(axisCount / 12, 0).toFixed(6));
  return out;
}

function scoreWithLinearModel({ model, featureMap }) {
  const values = new Array(model.featureIds.length);
  let score = model.bias;
  for (let i = 0; i < model.featureIds.length; i++) {
    const id = model.featureIds[i];
    const value = toFinite(featureMap[id], 0);
    values[i] = value;
    score += value * model.weights[i];
  }
  return { score: Number(score.toFixed(9)), vector: values };
}

function softmaxRows(rows, temperature = 1) {
  if (!rows.length) return [];
  const temp = Math.max(0.01, Number(temperature || 1));
  const maxLogit = rows.reduce((m, row) => Math.max(m, row.score), Number.NEGATIVE_INFINITY);
  const exps = rows.map((row) => Math.exp((row.score - maxLogit) / temp));
  const denom = exps.reduce((s, x) => s + x, 0);
  if (!(denom > 0)) {
    const uniform = 1 / rows.length;
    return rows.map((row) => ({ ...row, probability: Number(uniform.toFixed(9)) }));
  }
  return rows.map((row, idx) => ({
    ...row,
    probability: Number((exps[idx] / denom).toFixed(9))
  }));
}

// Deterministic projection of TaskContract into the controls-summary shape
// the theme scoring model consumes. Replaces the legacy IntentPosterior read
// for canonical-path callers; uxMode is mapped to interactionLevel/latencyNorm
// because TaskContract does not carry those scalars directly.
const TASK_CONTRACT_UX_MODE_INTERACTION = Object.freeze({
  one_shot: "low",
  guided_task: "medium",
  interactive_edit: "high",
  streaming_view: "low",
  decision_board: "high"
});
const TASK_CONTRACT_UX_MODE_LATENCY_BUDGET_MS = Object.freeze({
  one_shot: 600,
  guided_task: 1100,
  interactive_edit: 1400,
  streaming_view: 900,
  decision_board: 1600
});
const TASK_CONTRACT_RISK_TO_STRICTNESS = Object.freeze({
  relaxed: "relaxed",
  balanced: "balanced",
  strict: "strict"
});

export function controlsSummaryFromTaskContract(taskContract) {
  if (!isObj(taskContract)) {
    throw new Error("theme-selector: taskContract object required for controlsSummaryFromTaskContract");
  }
  const designIntent = isObj(taskContract.designIntent) ? taskContract.designIntent : {};
  const uxMode = String(taskContract.uxMode || "guided_task");
  const interactionLevel = TASK_CONTRACT_UX_MODE_INTERACTION[uxMode] || "medium";
  const latencyBudgetMs = TASK_CONTRACT_UX_MODE_LATENCY_BUDGET_MS[uxMode] ?? 1100;
  const riskStrictness = TASK_CONTRACT_RISK_TO_STRICTNESS[String(taskContract.riskLevel || "balanced")] || "balanced";
  return {
    density: clamp01(designIntent.density, 0.5),
    latencyNorm: clamp01(latencyBudgetMs / 3000, 0.3),
    layoutBias: normalizeLayoutBias(designIntent.layoutBias),
    tone: normalizeTone(designIntent.tone),
    interactionLevel: normalizeInteractionLevel(interactionLevel),
    riskStrictness: normalizeRiskStrictness(riskStrictness)
  };
}

export function selectThemeFromSpace({
  themeSpace,
  taskContract = null,
  intentControls = null,
  themePreferences = null,
  nowIso = null,
  rankingLimit = 8
} = {}) {
  if (!taskContract && !intentControls) {
    throw new Error("theme-selector: selectThemeFromSpace requires taskContract (preferred) or intentControls (legacy)");
  }
  const space = normalizeThemeSpace(themeSpace);
  const controls = taskContract
    ? controlsSummaryFromTaskContract(taskContract)
    : controlsSummary(intentControls);
  const preferences = normalizeThemePreferencesInput({
    rawPreferences: themePreferences,
    defaults: space.defaults,
    axes: space.axes
  });
  const intentTargets = computeIntentAxisTargets({ controls, axes: space.axes });

  const scored = space.themes.map((theme) => {
    const featureMap = buildFeatureMap({ controls, preferences, intentTargets, theme });
    const scoredRow = scoreWithLinearModel({ model: space.selectorModel, featureMap });
    return {
      theme,
      score: scoredRow.score,
      featureMap,
      featureVector: scoredRow.vector
    };
  });
  scored.sort((a, b) => (b.score - a.score) || a.theme.themeId.localeCompare(b.theme.themeId));

  const ranked = softmaxRows(scored, space.selectorModel.temperature);
  const cappedLimit = Math.max(1, Math.min(64, Math.floor(toFinite(rankingLimit, 8))));
  const ranking = ranked.slice(0, cappedLimit).map((row) => ({
    themeId: row.theme.themeId,
    label: row.theme.label,
    score: row.score,
    probability: row.probability
  }));

  const overrideThemeId = String(preferences.overrideThemeId || "").trim();
  const selected = overrideThemeId
    ? ranked.find((row) => row.theme.themeId === overrideThemeId) || ranked[0]
    : ranked[0];
  if (!selected) throw new Error("theme-selector: no theme candidates available");

  const payload = {
    schemaVersion: 1,
    selectedAt: String(nowIso || new Date().toISOString()),
    spaceId: space.spaceId,
    spaceHash: space.spaceHash,
    model: {
      modelType: space.selectorModel.modelType,
      modelId: space.selectorModel.modelId,
      modelHash: space.selectorModel.modelHash
    },
    selectedThemeId: selected.theme.themeId,
    selectedTheme: {
      themeId: selected.theme.themeId,
      label: selected.theme.label,
      axisValues: selected.theme.axisValues,
      tokens: selected.theme.tokens
    },
    selectionReason: overrideThemeId ? "user_override" : "max_score",
    preferences,
    intentTargets,
    ranking,
    featureIds: space.selectorModel.featureIds.slice(),
    selectedFeatureVectorHash: {
      alg: "sha256",
      hex: sha256HexJSON(selected.featureVector)
    }
  };
  return {
    ...payload,
    outputHash: {
      alg: "sha256",
      hex: sha256HexJSON(payload)
    }
  };
}

export function normalizeThemeSelection(selection) {
  if (!isObj(selection)) {
    throw new Error("theme-selector: theme selection must be an object");
  }
  const schemaVersion = Number(selection.schemaVersion);
  if (schemaVersion !== 1) {
    throw new Error(`theme-selector: theme selection schemaVersion=1 required (got ${selection.schemaVersion ?? "missing"})`);
  }
  const selectedThemeId = String(selection.selectedThemeId || "").trim();
  if (!selectedThemeId) {
    throw new Error("theme-selector: theme selection selectedThemeId required");
  }
  const selectedTheme = safeObj(selection.selectedTheme);
  const themeIdInBody = String(selectedTheme.themeId || selectedThemeId).trim();
  const tokens = normalizeCssTokens(selectedTheme.tokens);
  if (!Object.keys(tokens).length) {
    throw new Error("theme-selector: selectedTheme.tokens must include CSS custom properties");
  }

  const normalized = {
    schemaVersion: 1,
    selectedAt: String(selection.selectedAt || ""),
    spaceId: String(selection.spaceId || ""),
    spaceHash: normalizeHash(selection.spaceHash, selection.spaceId || {}),
    model: {
      modelType: String(selection?.model?.modelType || ""),
      modelId: String(selection?.model?.modelId || ""),
      modelHash: normalizeHash(selection?.model?.modelHash, selection?.model || null)
    },
    selectedThemeId: themeIdInBody,
    selectedTheme: {
      themeId: themeIdInBody,
      label: String(selectedTheme.label || themeIdInBody),
      axisValues: safeObj(selectedTheme.axisValues),
      tokens
    },
    selectionReason: String(selection.selectionReason || "max_score"),
    preferences: safeObj(selection.preferences),
    intentTargets: safeObj(selection.intentTargets),
    ranking: Array.isArray(selection.ranking) ? selection.ranking.map((row) => ({
      themeId: String(row?.themeId || ""),
      label: String(row?.label || row?.themeId || ""),
      score: toFinite(row?.score, 0),
      probability: clamp01(row?.probability, 0)
    })) : [],
    featureIds: Array.isArray(selection.featureIds) ? selection.featureIds.map((x) => String(x || "")) : [],
    selectedFeatureVectorHash: normalizeHash(selection.selectedFeatureVectorHash),
    outputHash: normalizeHash(selection.outputHash, selection)
  };
  return normalized;
}

export function createThemeSelectorProvider({ themeSpace }) {
  const normalizedSpace = normalizeThemeSpace(themeSpace);
  return {
    spaceId: normalizedSpace.spaceId,
    select(input = {}) {
      return selectThemeFromSpace({
        themeSpace: normalizedSpace,
        taskContract: input.taskContract || null,
        intentControls: input.intentControls || null,
        themePreferences: input.themePreferences || null,
        nowIso: input.nowIso || null,
        rankingLimit: input.rankingLimit || 8
      });
    }
  };
}

export function attachThemeSelectionToCG({ cg, themeSelection, nowIso = null } = {}) {
  if (!isObj(cg)) throw new Error("theme-selector: attachThemeSelectionToCG requires cg object");
  if (!themeSelection) return cg;
  const normalized = normalizeThemeSelection(themeSelection);
  const nextLayout = {
    ...(isObj(cg.layout) ? cg.layout : {}),
    theme: {
      schemaVersion: 1,
      selectedAt: String(nowIso || normalized.selectedAt || new Date().toISOString()),
      selectionHash: normalized.outputHash,
      spaceId: normalized.spaceId,
      selectedThemeId: normalized.selectedThemeId,
      axisValues: normalized.selectedTheme.axisValues,
      tokens: normalized.selectedTheme.tokens,
      model: normalized.model
    }
  };
  return {
    ...cg,
    layout: nextLayout
  };
}
