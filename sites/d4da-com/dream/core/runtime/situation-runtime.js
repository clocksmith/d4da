import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { clamp01, cloneJSON, isObj, toFinite } from "../util/helpers.js";

const DEFAULT_RULE_ASSET = Object.freeze({
  schemaVersion: 1,
  artifactId: "dream.ambient.opportunity-rules.empty",
  version: "0.0.0",
  thresholds: { minConfidence: 0, maxOpportunities: 8 },
  rules: []
});

const CONDITION_OPS = new Set([
  "eq",
  "neq",
  "exists",
  "in",
  "not_in",
  "gte",
  "lte",
  "gt",
  "lt",
  "includes"
]);

const PART_OF_DAY_BUCKETS = Object.freeze([
  { id: "night", startHour: 0, endHour: 5 },
  { id: "morning", startHour: 5, endHour: 12 },
  { id: "afternoon", startHour: 12, endHour: 17 },
  { id: "evening", startHour: 17, endHour: 22 },
  { id: "night", startHour: 22, endHour: 24 }
]);

function toHashObject(hex) {
  const normalized = String(hex || "");
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new Error("situation-runtime: invalid sha256 hex");
  }
  return { alg: "sha256", hex: normalized };
}

function hashObject(value) {
  return toHashObject(sha256HexJSON(value));
}

function normalizeString(value, fallback = "") {
  return String(value == null ? fallback : value).trim();
}

function normalizeIso(value, fallback) {
  const raw = normalizeString(value);
  if (raw) return raw;
  return normalizeString(fallback || new Date().toISOString());
}

function normalizeInteger(value, fallback = 0) {
  const n = Math.floor(toFinite(value, fallback));
  return Number.isFinite(n) ? n : fallback;
}

function normalizeNumberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function getByPath(obj, path) {
  const parts = String(path || "").split(".").filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (!isObj(cur) && !Array.isArray(cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function sortObjectKeys(value) {
  if (Array.isArray(value)) return value.map(sortObjectKeys);
  if (!isObj(value)) return value;
  const out = {};
  for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b))) {
    out[key] = sortObjectKeys(value[key]);
  }
  return out;
}

function partOfDayFromHour(hour) {
  const h = Math.max(0, Math.min(23, normalizeInteger(hour, 0)));
  const row = PART_OF_DAY_BUCKETS.find((bucket) => h >= bucket.startHour && h < bucket.endHour);
  return row?.id || "night";
}

function normalizeLocalTime({ nowIso, input = null } = {}) {
  const iso = normalizeIso(input?.iso || input?.nowIso, nowIso);
  const date = new Date(iso);
  const valid = Number.isFinite(date.getTime());
  const hour = Number.isFinite(input?.hour)
    ? Math.max(0, Math.min(23, normalizeInteger(input.hour, 0)))
    : (valid ? date.getHours() : 0);
  const dayOfWeek = Number.isFinite(input?.dayOfWeek)
    ? Math.max(0, Math.min(6, normalizeInteger(input.dayOfWeek, 0)))
    : (valid ? date.getDay() : 0);
  const partOfDay = normalizeString(input?.partOfDay) || partOfDayFromHour(hour);
  return {
    iso,
    timezone: normalizeString(input?.timezone) || "local",
    hour,
    dayOfWeek,
    partOfDay,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6
  };
}

function summarizePersonalState(personalState) {
  const src = isObj(personalState) ? personalState : {};
  const home = isObj(src.home_location) ? src.home_location : isObj(src.homeLocation) ? src.homeLocation : null;
  const usualPeople = Array.isArray(src.usual_people)
    ? src.usual_people
    : Array.isArray(src.usualPeople)
      ? src.usualPeople
      : [];
  const favoriteCuisines = Array.isArray(src.favorite_cuisines)
    ? src.favorite_cuisines
    : Array.isArray(src.favoriteCuisines)
      ? src.favoriteCuisines
      : (typeof src.favorite_cuisines === "string"
          ? src.favorite_cuisines.split(",").map((s) => s.trim()).filter(Boolean)
          : []);
  const connected = Array.isArray(src.connected_accounts)
    ? src.connected_accounts
    : Array.isArray(src.connectedAccounts)
      ? src.connectedAccounts
      : [];
  return {
    hasHomeLocation: !!home,
    homeLabel: normalizeString(home?.label || home?.name) || null,
    usualPeopleCount: usualPeople.length,
    favoriteCuisines: favoriteCuisines.map(String).slice(0, 12),
    connectedAccountKinds: connected
      .map((row) => normalizeString(row?.provider || row?.kind || row?.id))
      .filter(Boolean)
      .slice(0, 24)
  };
}

function normalizeWeather(input) {
  if (!isObj(input)) return null;
  const condition = normalizeString(input.condition || input.summary || input.kind).toLowerCase();
  if (!condition) return null;
  return {
    condition,
    temperatureF: normalizeNumberOrNull(input.temperatureF ?? input.tempF),
    temperatureC: normalizeNumberOrNull(input.temperatureC ?? input.tempC),
    precipitationChance: normalizeNumberOrNull(input.precipitationChance),
    sourceId: normalizeString(input.sourceId || input.source) || "local",
    observedAt: normalizeString(input.observedAt) || null
  };
}

function normalizeNextEvent(input) {
  if (!isObj(input)) return null;
  const title = normalizeString(input.title || input.summary || input.name);
  const minutes = normalizeNumberOrNull(input.minutesUntilStart);
  if (!title && minutes == null) return null;
  return {
    title: title || null,
    minutesUntilStart: minutes,
    locationLabel: normalizeString(input.locationLabel || input.location) || null,
    sourceId: normalizeString(input.sourceId || input.source) || "local_calendar"
  };
}

function normalizeActiveArtifact(input) {
  if (!isObj(input)) return null;
  const kind = normalizeString(input.kind);
  if (!kind) return null;
  const title = normalizeString(input.title || input.name);
  const text = typeof input.text === "string" ? input.text : "";
  const valueHash = input.valueHash
    ? toHashObject(input.valueHash.hex ?? input.valueHash)
    : hashObject({ kind, title, text: text.slice(0, 4096) });
  return {
    kind,
    title: title || null,
    sourceId: normalizeString(input.sourceId || input.source) || "local_surface",
    valueHash
  };
}

function normalizeContextStreams(streams) {
  const rows = Array.isArray(streams) ? streams : [];
  return rows.map((row, index) => {
    const kind = normalizeString(row?.kind || row?.streamKind) || "context";
    const value = row?.value == null ? null : row.value;
    return {
      streamId: normalizeString(row?.streamId || row?.id) || `stream_${index}`,
      kind,
      sourceId: normalizeString(row?.sourceId || row?.source) || "local",
      observedAt: normalizeString(row?.observedAt) || null,
      valueHash: row?.valueHash ? toHashObject(row.valueHash.hex ?? row.valueHash) : hashObject(value),
      summary: normalizeString(row?.summary).slice(0, 240) || null
    };
  }).sort((a, b) => a.streamId.localeCompare(b.streamId));
}

function frameHashInput(frame) {
  const {
    frameHash: _frameHash,
    ...rest
  } = frame;
  return sortObjectKeys(rest);
}

function opportunityHashInput(opportunity) {
  const {
    opportunityHash: _opportunityHash,
    ...rest
  } = opportunity;
  return sortObjectKeys(rest);
}

export function normalizeSituationFrame(frame) {
  if (!isObj(frame)) throw new Error("situation-runtime: situationFrame must be an object");
  const createdAt = normalizeIso(frame.createdAt || frame.nowIso);
  const userIntentText = String(frame?.userIntent?.text ?? frame.intentText ?? "");
  const normalized = {
    schemaVersion: Number.isFinite(frame.schemaVersion) ? Number(frame.schemaVersion) : 1,
    frameId: normalizeString(frame.frameId) || `sf_${sha256HexJSON({ createdAt, userIntentText }).slice(0, 16)}`,
    createdAt,
    sourceMode: normalizeString(frame.sourceMode) || "local_ambient",
    userIntent: {
      present: !!(frame?.userIntent?.present ?? userIntentText.trim().length > 0),
      text: userIntentText,
      textHash: hashObject(userIntentText)
    },
    localTime: normalizeLocalTime({ nowIso: createdAt, input: frame.localTime }),
    environment: isObj(frame.environment) ? cloneJSON(frame.environment) : {},
    contextStreams: normalizeContextStreams(frame.contextStreams),
    provenance: {
      localOnly: frame?.provenance?.localOnly !== false,
      sources: Array.isArray(frame?.provenance?.sources) ? frame.provenance.sources.map(String) : []
    }
  };
  if (isObj(frame.personalState)) normalized.personalState = cloneJSON(frame.personalState);
  if (isObj(frame.activeArtifact)) normalized.activeArtifact = normalizeActiveArtifact(frame.activeArtifact);
  normalized.frameHash = hashObject(frameHashInput(normalized));
  return Object.freeze(normalized);
}

export function buildSituationFrame({
  nowIso,
  intentText = "",
  ambientContext = null,
  situationFrame = null,
  envCaps = null,
  personalStateSnapshot = null
} = {}) {
  if (situationFrame != null) return normalizeSituationFrame(situationFrame);
  const createdAt = normalizeIso(nowIso);
  const ambient = isObj(ambientContext) ? ambientContext : {};
  const text = String(intentText || "");
  const weather = normalizeWeather(ambient.weather || ambient.environment?.weather);
  const nextEvent = normalizeNextEvent(ambient.calendar?.nextEvent || ambient.nextEvent);
  const activeArtifact = normalizeActiveArtifact(ambient.activeArtifact);
  const device = {
    online: typeof ambient.device?.online === "boolean" ? ambient.device.online : null,
    supportsWebGPU: !!(envCaps?.supportsWebGPU ?? ambient.device?.supportsWebGPU),
    supportsOPFS: !!(envCaps?.supportsOPFS ?? ambient.device?.supportsOPFS),
    supportsFilePicker: !!(envCaps?.supportsFilePicker ?? ambient.device?.supportsFilePicker)
  };
  const personal = summarizePersonalState(
    personalStateSnapshot || ambient.personalState || ambient.personalStateSnapshot || null
  );
  const environment = {
    device,
    ...(weather ? { weather } : {}),
    ...(nextEvent ? { calendar: { nextEvent } } : {}),
    ...(isObj(ambient.location) ? { location: cloneJSON(ambient.location) } : {})
  };
  const frame = {
    schemaVersion: 1,
    frameId: `sf_${sha256HexJSON({ createdAt, text, ambient: environment }).slice(0, 16)}`,
    createdAt,
    sourceMode: "local_ambient",
    userIntent: {
      present: text.trim().length > 0,
      text,
      textHash: hashObject(text)
    },
    localTime: normalizeLocalTime({ nowIso: createdAt, input: ambient.localTime }),
    environment,
    contextStreams: normalizeContextStreams(ambient.contextStreams),
    personalState: personal,
    ...(activeArtifact ? { activeArtifact } : {}),
    provenance: {
      localOnly: true,
      sources: Array.from(new Set([
        "local_time",
        ...(weather ? [weather.sourceId] : []),
        ...(nextEvent ? [nextEvent.sourceId] : []),
        ...(activeArtifact ? [activeArtifact.sourceId] : []),
        ...(personal.hasHomeLocation || personal.usualPeopleCount || personal.favoriteCuisines.length ? ["personal_state"] : [])
      ])).sort((a, b) => a.localeCompare(b))
    }
  };
  frame.frameHash = hashObject(frameHashInput(frame));
  return Object.freeze(frame);
}

function validateCondition(condition, path) {
  if (!isObj(condition)) throw new Error(`${path}: condition must be an object`);
  const op = normalizeString(condition.op);
  if (!CONDITION_OPS.has(op)) throw new Error(`${path}: unsupported op "${op}"`);
  const fieldPath = normalizeString(condition.path);
  if (!fieldPath) throw new Error(`${path}: path required`);
  if ((op === "in" || op === "not_in") && !Array.isArray(condition.values)) {
    throw new Error(`${path}: values[] required for ${op}`);
  }
  if (!["exists", "in", "not_in"].includes(op) && !("value" in condition)) {
    throw new Error(`${path}: value required for ${op}`);
  }
}

function validateRule(rule, index) {
  if (!isObj(rule)) throw new Error(`opportunity-rules.rules[${index}]: rule must be an object`);
  if (!normalizeString(rule.ruleId)) throw new Error(`opportunity-rules.rules[${index}]: ruleId required`);
  if (!isObj(rule.when)) throw new Error(`opportunity-rules.rules[${index}].when: object required`);
  const groups = [];
  if (Array.isArray(rule.when.all)) groups.push(["all", rule.when.all]);
  if (Array.isArray(rule.when.any)) groups.push(["any", rule.when.any]);
  if (!groups.length) throw new Error(`opportunity-rules.rules[${index}].when: all[] or any[] required`);
  for (const [groupId, conditions] of groups) {
    conditions.forEach((condition, cIdx) => validateCondition(
      condition,
      `opportunity-rules.rules[${index}].when.${groupId}[${cIdx}]`
    ));
  }
  if (!normalizeString(rule.goalTextTemplate || rule.goalText)) {
    throw new Error(`opportunity-rules.rules[${index}]: goalTextTemplate required`);
  }
}

export function normalizeOpportunityRuleAsset(ruleAsset = null) {
  const asset = isObj(ruleAsset) ? ruleAsset : DEFAULT_RULE_ASSET;
  const rules = Array.isArray(asset.rules) ? asset.rules : [];
  rules.forEach(validateRule);
  return Object.freeze({
    schemaVersion: Number.isFinite(asset.schemaVersion) ? Number(asset.schemaVersion) : 1,
    artifactId: normalizeString(asset.artifactId) || "dream.ambient.opportunity-rules",
    version: normalizeString(asset.version) || "0.0.0",
    thresholds: {
      minConfidence: clamp01(asset.thresholds?.minConfidence ?? 0),
      maxOpportunities: Math.max(1, Math.min(32, normalizeInteger(asset.thresholds?.maxOpportunities, 8)))
    },
    rules: rules.map((rule) => Object.freeze(cloneJSON(rule)))
  });
}

function compareValue(a, b) {
  if (typeof a === "string" || typeof b === "string") {
    return String(a).localeCompare(String(b));
  }
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a).localeCompare(String(b));
}

function conditionMatches(condition, situationFrame) {
  const actual = getByPath(situationFrame, condition.path);
  const op = normalizeString(condition.op);
  if (op === "exists") return condition.value === false ? actual == null : actual != null;
  if (op === "eq") return actual === condition.value;
  if (op === "neq") return actual !== condition.value;
  if (op === "in") return condition.values.includes(actual);
  if (op === "not_in") return !condition.values.includes(actual);
  if (op === "includes") {
    if (Array.isArray(actual)) return actual.includes(condition.value);
    return String(actual || "").includes(String(condition.value));
  }
  const cmp = compareValue(actual, condition.value);
  if (op === "gte") return cmp >= 0;
  if (op === "lte") return cmp <= 0;
  if (op === "gt") return cmp > 0;
  if (op === "lt") return cmp < 0;
  return false;
}

function ruleMatches(rule, situationFrame) {
  const all = Array.isArray(rule.when?.all) ? rule.when.all : [];
  const any = Array.isArray(rule.when?.any) ? rule.when.any : [];
  if (all.length && !all.every((condition) => conditionMatches(condition, situationFrame))) return false;
  if (any.length && !any.some((condition) => conditionMatches(condition, situationFrame))) return false;
  return true;
}

function renderTemplate(template, situationFrame) {
  return String(template || "").replace(/\{([^}]+)\}/g, (_match, rawPath) => {
    const value = getByPath(situationFrame, String(rawPath || "").trim());
    if (value == null) return "";
    if (typeof value === "object") return "";
    return String(value);
  }).replace(/\s+/g, " ").trim();
}

function opportunityFromRule({ rule, situationFrame, createdAt }) {
  const goalText = normalizeString(renderTemplate(rule.goalTextTemplate || rule.goalText, situationFrame));
  const base = {
    schemaVersion: 1,
    opportunityId: `op_${sha256HexJSON({
      ruleId: rule.ruleId,
      frameHash: situationFrame.frameHash?.hex,
      goalText
    }).slice(0, 16)}`,
    createdAt,
    ruleRef: {
      ruleId: normalizeString(rule.ruleId),
      version: normalizeString(rule.version) || "0.0.0"
    },
    situationFrameHash: situationFrame.frameHash,
    goalText,
    confidence: clamp01(rule.confidence ?? 0.5),
    priority: normalizeInteger(rule.priority, 0),
    microUxRole: normalizeString(rule.microUxRole) || "ambient_widget",
    interruptLevel: normalizeString(rule.interruptLevel) || "passive",
    expectedSources: Array.isArray(rule.expectedSources) ? rule.expectedSources.map(String) : ["situation_frame"],
    requiredCapabilities: Array.isArray(rule.requiredCapabilities) ? rule.requiredCapabilities.map(String) : [],
    reasons: Array.isArray(rule.reasons)
      ? rule.reasons.map((reason) => renderTemplate(reason, situationFrame)).filter(Boolean).slice(0, 8)
      : []
  };
  base.opportunityHash = hashObject(opportunityHashInput(base));
  return Object.freeze(base);
}

export function detectOpportunities({
  situationFrame,
  ruleAsset = null,
  nowIso = null
} = {}) {
  const frame = normalizeSituationFrame(situationFrame);
  const asset = normalizeOpportunityRuleAsset(ruleAsset);
  const createdAt = normalizeIso(nowIso, frame.createdAt);
  const minConfidence = asset.thresholds.minConfidence;
  const out = [];
  for (const rule of asset.rules) {
    if (rule.enabled === false) continue;
    if (!ruleMatches(rule, frame)) continue;
    const opportunity = opportunityFromRule({ rule, situationFrame: frame, createdAt });
    if (opportunity.confidence < minConfidence) continue;
    out.push(opportunity);
  }
  out.sort((a, b) =>
    (b.priority - a.priority)
    || (b.confidence - a.confidence)
    || a.opportunityId.localeCompare(b.opportunityId)
  );
  return Object.freeze(out.slice(0, asset.thresholds.maxOpportunities));
}

export function resolveActiveOpportunity({
  opportunities = [],
  activeOpportunityId = null
} = {}) {
  const rows = Array.isArray(opportunities) ? opportunities : [];
  const requested = normalizeString(activeOpportunityId);
  if (requested) {
    const match = rows.find((row) => row?.opportunityId === requested || row?.ruleRef?.ruleId === requested);
    if (match) return match;
  }
  return rows[0] || null;
}

export function resolveIntentFromSituation({
  intentText = "",
  situationFrame = null,
  opportunities = [],
  activeOpportunityId = null
} = {}) {
  const explicit = String(intentText || "").trim();
  const activeOpportunity = resolveActiveOpportunity({ opportunities, activeOpportunityId });
  if (explicit) {
    return Object.freeze({
      intentText: explicit,
      intentSource: "user_text",
      activeOpportunity
    });
  }
  if (activeOpportunity?.goalText) {
    return Object.freeze({
      intentText: activeOpportunity.goalText,
      intentSource: "ambient_opportunity",
      activeOpportunity
    });
  }
  const frameText = String(situationFrame?.userIntent?.text || "").trim();
  return Object.freeze({
    intentText: frameText,
    intentSource: frameText ? "situation_frame_user_intent" : "none",
    activeOpportunity
  });
}

export function situationContextText({
  situationFrame,
  activeOpportunity = null
} = {}) {
  const frame = situationFrame ? normalizeSituationFrame(situationFrame) : null;
  if (!frame) return "";
  const lines = [
    `local_time=${frame.localTime.partOfDay};hour=${frame.localTime.hour};weekend=${frame.localTime.isWeekend}`,
    frame.environment?.weather
      ? `weather=${frame.environment.weather.condition};temperatureF=${frame.environment.weather.temperatureF ?? ""}`
      : "",
    frame.environment?.calendar?.nextEvent
      ? `next_event=${frame.environment.calendar.nextEvent.title || ""};minutes=${frame.environment.calendar.nextEvent.minutesUntilStart ?? ""}`
      : "",
    frame.activeArtifact
      ? `active_artifact=${frame.activeArtifact.kind};title=${frame.activeArtifact.title || ""}`
      : "",
    activeOpportunity?.goalText ? `ambient_goal=${activeOpportunity.goalText}` : ""
  ].filter(Boolean);
  return lines.join("\n");
}

export function situationFrameHash(situationFrame) {
  return normalizeSituationFrame(situationFrame).frameHash;
}

export function opportunityHash(opportunity) {
  if (!isObj(opportunity)) throw new Error("situation-runtime: opportunity must be an object");
  return opportunity.opportunityHash
    ? toHashObject(opportunity.opportunityHash.hex ?? opportunity.opportunityHash)
    : hashObject(opportunityHashInput(opportunity));
}

export function hashTextForSituation(text) {
  return toHashObject(sha256HexString(String(text || "")));
}
