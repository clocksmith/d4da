import { normalizeDopplerGraphDelta } from './doppler-graph-delta.js';

export const DOPPLER_INTENT_VERSION = 'grid.doppler-intent.v1';

const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_MAX_TOKENS = 360;

const ALLOWED_ASSEMBLIES = new Set([
  'prop', 'creature', 'vehicle', 'ship', 'terminal', 'urban_block', 'house',
  'industrial', 'sacred', 'tower', 'gate', 'wall', 'bridge', 'stairs',
  'monument', 'room_set', 'furniture', 'machine', 'tree', 'plant',
  'water_ring', 'market', 'lab', 'corridor', 'fortified',
]);

const ALLOWED_RELATIONS = new Set([
  'near', 'beside', 'with', 'on', 'above', 'over', 'under', 'below',
  'inside', 'around', 'behind', 'in_front_of',
]);

export class DopplerIntentAnalyzer {
  constructor(opts = {}) {
    this.enabled = opts.enabled === true;
    this.moduleUrl = opts.moduleUrl || null;
    this.model = normalizeModelOption(opts.model);
    this.timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    this.maxTokens = Number.isFinite(opts.maxTokens) ? opts.maxTokens : DEFAULT_MAX_TOKENS;
    this.dopplerPromise = null;
    this.unavailableReason = null;
  }

  get active() {
    return this.enabled && !!this.moduleUrl && !!this.model;
  }

  async analyze(intentText, ctx = {}) {
    if (!this.active) return null;
    const isAborted = ctx.isAborted || (() => false);
    const onStatus = ctx.onStatus || (() => {});
    if (this.unavailableReason) return unavailable(this.unavailableReason);
    let doppler = null;
    try {
      doppler = await this.loadDoppler();
    } catch (error) {
      this.unavailableReason = error?.message || String(error);
      return unavailable(this.unavailableReason);
    }

    try {
      if (isAborted()) return { aborted: true };
      onStatus('asking Doppler for residual composition hints...', 'info');
      const prompt = buildPrompt(intentText);
      const result = await withTimeout(
        runDopplerText(doppler, prompt, {
          model: this.model,
          maxTokens: this.maxTokens,
          temperature: 0.1,
          topP: 0.9,
          stopSequences: ['\n\n```', '<end_of_turn>'],
          onProgress: (event) => {
            const message = typeof event?.message === 'string' ? event.message.trim() : '';
            if (message) onStatus(`Doppler: ${message}`, 'info');
          },
        }),
        this.timeoutMs
      );
      if (isAborted()) return { aborted: true };
      return normalizeDopplerIntentHints(parseJsonObject(result), { rawText: result });
    } catch (error) {
      return unavailable(error?.message || String(error));
    }
  }

  async loadDoppler() {
    if (!this.dopplerPromise) {
      this.dopplerPromise = import(this.moduleUrl).then((mod) => {
        const doppler = mod.doppler || mod.default;
        if (!doppler || (typeof doppler.text !== 'function' && typeof doppler.chatText !== 'function')) {
          throw new Error(`Doppler module at ${this.moduleUrl} did not export doppler.text/chatText.`);
        }
        return doppler;
      });
    }
    return this.dopplerPromise;
  }
}

export function normalizeDopplerIntentHints(raw, { rawText = '' } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const graphDelta = normalizeDopplerGraphDelta(raw.graphDelta && typeof raw.graphDelta === 'object' ? raw.graphDelta : raw);
  const objects = normalizeObjects(raw.objects);
  const relations = normalizeRelations(raw.relations);
  const components = normalizeComponentList(raw.components)
    .filter((id) => id.startsWith('scene/'))
    .slice(0, 12);
  const features = normalizeFeatureList(raw.features)
    .filter((id) => /^has[A-Z][A-Za-z0-9]*$/.test(id))
    .slice(0, 20);
  const moods = normalizeStringList(raw.moods).slice(0, 8);
  return {
    version: 1,
    hintVersion: DOPPLER_INTENT_VERSION,
    source: 'doppler',
    rawText,
    biome: normalizeId(raw.biome),
    time: normalizeId(raw.time),
    camera: normalizeId(raw.camera),
    style: normalizeId(raw.style),
    objects,
    relations,
    graphDelta,
    components,
    features,
    moods,
    confidence: clamp01(raw.confidence ?? 0.68),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 500) : '',
  };
}

function normalizeObjects(objects) {
  if (!Array.isArray(objects)) return [];
  const out = [];
  const seen = new Set();
  for (const item of objects) {
    if (!item || typeof item !== 'object') continue;
    const kind = normalizeId(item.kind || item.noun || item.name);
    if (!kind || seen.has(kind)) continue;
    const assembly = normalizeAssembly(item.assembly);
    const phrase = normalizePhrase(item.phrase || item.label || kind);
    out.push({
      kind,
      label: titleCase(phrase || kind),
      assembly,
      phrase: phrase || kind,
      color: normalizeColor(item.color),
      modifiers: normalizeStringList(item.modifiers).slice(0, 8),
      count: normalizeCount(item.count),
      confidence: clamp01(item.confidence ?? 0.7),
    });
    seen.add(kind);
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeRelations(relations) {
  if (!Array.isArray(relations)) return [];
  const out = [];
  for (const rel of relations) {
    if (!rel || typeof rel !== 'object') continue;
    const kind = normalizeId(rel.kind);
    const from = normalizeId(rel.from);
    const to = normalizeId(rel.to);
    if (!ALLOWED_RELATIONS.has(kind) || !from || !to || from === to) continue;
    out.push({ kind, from, to, inferred: true, sourceFrame: 'doppler:intent' });
    if (out.length >= 12) break;
  }
  return out;
}

function buildPrompt(intentText) {
  return [
    'Return strict JSON only. No markdown.',
    'You convert arbitrary English scene requests into composable WebGPU primitive scene hints.',
    'Do not invent unavailable proper-name geometry; map it to primitive object assemblies.',
    'JSON schema:',
    '{',
    '  "biome": "forest|city|room|void|underwater|coast|desert|mountain|snow|sky|cave|volcanic|meadow|null",',
    '  "time": "noon|dawn|dusk|night|midnight|overcast|null",',
    '  "objects": [{"kind":"noun_head","assembly":"prop|creature|vehicle|ship|terminal|urban_block|house|industrial|sacred|tower|gate|wall|bridge|stairs|monument|room_set|furniture|machine|tree|plant|water_ring|market|lab|corridor|fortified","phrase":"source phrase","count":1,"color":null,"modifiers":["short adjectives"],"confidence":0.0}],',
    '  "relations": [{"kind":"near|beside|with|on|above|over|under|below|inside|around|behind|in_front_of","from":"object kind","to":"object kind"}],',
    '  "graphDelta": {"objects":[same objects],"relations":[same relations],"features":[same features],"components":[same components],"moods":[same moods],"confidence":0.0},',
    '  "features": ["hasFire","hasRoad","hasLake","hasNeon"],',
    '  "components": ["scene/world-objects"],',
    '  "moods": ["magical","eerie","futuristic"],',
    '  "style": "short_style_label_or_null",',
    '  "confidence": 0.0,',
    '  "notes": "short reason"',
    '}',
    `Scene request: ${JSON.stringify(String(intentText || '').slice(0, 1600))}`,
  ].join('\n');
}

async function runDopplerText(doppler, prompt, options) {
  if (typeof doppler.chatText === 'function') {
    const response = await doppler.chatText([
      { role: 'system', content: 'You are a strict JSON scene parser.' },
      { role: 'user', content: prompt },
    ], options);
    return typeof response === 'string' ? response : String(response?.content || '');
  }
  return doppler.text(prompt, options);
}

function parseJsonObject(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Doppler returned an empty response.');
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('Doppler response did not contain a JSON object.');
    return JSON.parse(raw.slice(start, end + 1));
  }
}

function normalizeModelOption(model) {
  if (!model) return null;
  if (typeof model === 'object') return model;
  const value = String(model).trim();
  if (!value) return null;
  if (/^(https?:|file:|\/)/.test(value)) return { url: value };
  return value;
}

function normalizeAssembly(value) {
  const assembly = normalizeId(value) || 'prop';
  return ALLOWED_ASSEMBLIES.has(assembly) ? assembly : 'prop';
}

function normalizeStringList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => normalizePhrase(v)).filter(Boolean))];
}

function normalizeFeatureList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => String(v ?? '').trim()).filter(Boolean))];
}

function normalizeComponentList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => String(v ?? '').trim()).filter(Boolean))];
}

function normalizeId(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function normalizePhrase(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

function normalizeColor(value) {
  const color = normalizeId(value);
  return color || null;
}

function normalizeCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(12, Math.floor(n)));
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function titleCase(phrase) {
  return String(phrase || '').replace(/\b[a-z]/g, (m) => m.toUpperCase());
}

function unavailable(reason) {
  return {
    version: 1,
    hintVersion: DOPPLER_INTENT_VERSION,
    source: 'doppler',
    unavailable: true,
    reason,
  };
}

function withTimeout(promise, timeoutMs) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Doppler intent analysis timed out after ${timeoutMs}ms.`)), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}
