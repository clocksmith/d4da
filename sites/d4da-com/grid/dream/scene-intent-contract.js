import { meaningfulTokens } from './util.js';
import { fnv1a32 } from './semantic-features.js';

export const SCENE_INTENT_CONTRACT_VERSION = 'grid.scene-intent-contract.v1';

const STYLE_RULES = [
  style('studio_ghibli', /\b(studio\s+ghibli|ghibli|miyazaki)\b/i, ['magical', 'peaceful'], ['soft shapes', 'pastoral color']),
  style('noir', /\b(noir|hardboiled|detective film)\b/i, ['austere', 'eerie'], ['high contrast', 'wet streets']),
  style('cyberpunk', /\b(cyberpunk|blade runner|neon noir)\b/i, ['futuristic', 'eerie'], ['neon', 'rain']),
  style('brutalist', /\b(brutalist|concrete brutalism)\b/i, ['austere'], ['concrete massing']),
  style('baroque', /\b(baroque|ornate|rococo)\b/i, ['medieval', 'epic'], ['ornate silhouette']),
  style('bauhaus', /\b(bauhaus|modernist)\b/i, ['austere'], ['geometric clarity']),
  style('art_deco', /\b(art deco|deco)\b/i, ['epic'], ['stepped geometry', 'metal accents']),
  style('watercolor', /\b(watercolor|watercolour|ink wash)\b/i, ['peaceful'], ['soft color grading']),
  style('vaporwave', /\b(vaporwave|synthwave|retrowave)\b/i, ['futuristic', 'vibrant'], ['neon gradients']),
  style('solarpunk', /\b(solarpunk|eco futurist|eco-futurist)\b/i, ['futuristic', 'peaceful'], ['greenery', 'warm light']),
];

const METAPHOR_RULES = [
  metaphor('liminal', /\b(liminal|dreamlike|uncanny|threshold space)\b/i, ['austere', 'eerie']),
  metaphor('lonely', /\b(lonely|isolated|solitary|alone)\b/i, ['austere']),
  metaphor('fairytale', /\b(fairytale|storybook|enchanted|mythic)\b/i, ['magical', 'medieval']),
  metaphor('apocalyptic', /\b(apocalyptic|post-apocalyptic|dystopian|ruined future)\b/i, ['apocalyptic', 'eerie']),
  metaphor('sacred', /\b(sacred|holy|ritual|ceremonial)\b/i, ['ancient', 'epic']),
];

const ACTION_RULES = [
  action('suspended_motion', /\b(floating|hovering|levitating|drifting|flying|gliding|rising)\b/i, {
    subjectModifiers: ['floating'],
    relationKind: 'above',
    featureBoosts: {},
  }),
  action('pursuit', /\b(chasing|chase|pursuing|pursues|following|stalking)\b/i, {
    relationKind: 'near',
  }),
  action('orbiting', /\b(circling|orbiting|encircling|surrounding)\b/i, {
    relationKind: 'around',
  }),
  action('combustion', /\b(burning|on fire|ignited|flaming|ablaze)\b/i, {
    subjectModifiers: ['burning'],
    featureBoosts: { hasFire: true },
    particles: ['fire', 'smoke'],
  }),
  action('explosion', /\b(exploding|explosion|blast|detonating|bursting)\b/i, {
    subjectModifiers: ['broken', 'burning'],
    featureBoosts: { hasFire: true },
    particles: ['sparks', 'smoke'],
  }),
  action('lightning_strike', /\b(struck by lightning|lightning strikes|lightning striking|thunderbolt hits)\b/i, {
    subjectModifiers: ['glowing'],
    featureBoosts: { hasLightning: true },
    particles: ['sparks'],
  }),
  action('collapse', /\b(collapsing|collapsed|crumbling|falling apart|shattered)\b/i, {
    subjectModifiers: ['broken', 'ruined'],
    featureBoosts: { hasRuins: true },
  }),
  action('crash', /\b(crashing|crashed|wrecked|shipwrecked)\b/i, {
    subjectModifiers: ['crashed', 'broken'],
    featureBoosts: { hasRuins: true },
  }),
  action('submerge', /\b(sinking|sunken|submerged|drowned|underwater)\b/i, {
    subjectModifiers: ['sunken', 'submerged'],
    featureBoosts: { hasUnderwater: true },
  }),
  action('overgrowth', /\b(overgrown|covered in vines|reclaimed by nature|mossy)\b/i, {
    subjectModifiers: ['overgrown'],
    featureBoosts: { hasVines: true },
  }),
];

export function buildSceneIntentContract(text, {
  matches = [],
  objects = [],
  semanticHints = [],
  dopplerHints = null,
} = {}) {
  const raw = String(text || '');
  const lower = raw.toLowerCase();
  const clauses = extractClauses(raw);
  const styles = STYLE_RULES.filter((rule) => rule.re.test(raw)).map((rule) => ({
    id: rule.id,
    phrase: firstMatch(raw, rule.re),
    moods: rule.moods,
    materialHints: rule.materialHints,
    source: 'style_ref',
    confidence: 0.86,
  }));
  const metaphors = METAPHOR_RULES.filter((rule) => rule.re.test(raw)).map((rule) => ({
    id: rule.id,
    phrase: firstMatch(raw, rule.re),
    moods: rule.moods,
    source: 'metaphor',
    confidence: 0.78,
  }));
  const properNouns = extractProperNouns(raw, matches);
  const actionFrames = extractActionFrames(raw, objects);
  const modelSlots = inferModelSlots({
    lower,
    objects,
    properNouns,
    semanticHints,
    actionFrames,
  });

  if (dopplerHints) {
    if (Array.isArray(dopplerHints.objects)) {
      for (const obj of dopplerHints.objects) {
        if (obj.confidence >= 0.72) {
          modelSlots.push(slot('object_shape', obj.phrase || obj.kind, obj.kind, obj.confidence));
        }
      }
    }
  }

  const negatedTerms = extractNegations(lower);

  const shapeFingerprint = {
    clauses: clauses.map((c) => c.connector || 'root'),
    styles: styles.map((s) => s.id).sort(),
    metaphors: metaphors.map((m) => m.id).sort(),
    actions: actionFrames.map((a) => a.id).sort(),
    objectAssemblies: [...new Set((objects || []).map((o) => o.assembly || 'none'))].sort(),
    objectRoles: [...new Set((objects || []).map((o) => roleForObject(o)))].sort(),
    modelSlotKinds: [...new Set(modelSlots.map((s) => s.kind))].sort(),
  };
  return {
    version: 1,
    contractVersion: SCENE_INTENT_CONTRACT_VERSION,
    textHash: `fnv1a32:${fnv1a32(lower).toString(16).padStart(8, '0')}`,
    shapeKey: `sic_${fnv1a32(JSON.stringify(shapeFingerprint)).toString(16).padStart(8, '0')}`,
    clauses,
    styles,
    metaphors,
    properNouns,
    actionFrames,
    modelSlots,
    shapeFingerprint,
    negatedTerms,
    channels: {
      grammar: clauses.length ? 'parsed' : 'empty',
      actions: actionFrames.length ? 'event_frames' : 'none',
      styles: styles.length || metaphors.length ? 'style_refs' : 'none',
      modelResidual: modelSlots.length ? 'needed' : 'not-needed',
    },
  };
}

export function applySceneIntentContract(contract, ctx) {
  if (!contract || !ctx) return;
  for (const item of [...(contract.styles || []), ...(contract.metaphors || [])]) {
    for (const mood of item.moods || []) ctx.moods?.add?.(mood);
  }
  for (const frame of contract.actionFrames || []) {
    for (const [feature, enabled] of Object.entries(frame.featureBoosts || {})) {
      if (enabled) ctx.features[feature] = true;
    }
    const subject = findObject(ctx.objects, frame.subjectKind, frame.subjectPhrase);
    if (subject) {
      for (const mod of frame.subjectModifiers || []) {
        subject.modifiers = subject.modifiers || [];
        if (!subject.modifiers.includes(mod)) subject.modifiers.push(mod);
      }
    }
    if (frame.particles?.includes('fire')) ctx.features.hasFire = true;
    if (frame.particles?.includes('sparks')) ctx.features.hasFireflies = true;
  }
}

export function contractRelations(contract) {
  const out = [];
  for (const frame of contract?.actionFrames || []) {
    if (!frame.relationKind || !frame.subjectKind || !frame.targetKind) continue;
    out.push({
      kind: frame.relationKind,
      from: frame.subjectKind,
      to: frame.targetKind,
      inferred: true,
      sourceFrame: `scene_intent_contract:${frame.id}`,
    });
  }
  return out;
}

function style(id, re, moods, materialHints) {
  return { id, re, moods, materialHints };
}

function metaphor(id, re, moods) {
  return { id, re, moods };
}

function action(id, re, opts = {}) {
  return { id, re, ...opts };
}

function extractClauses(raw) {
  const clauses = [];
  const re = /\b(while|as|then|and|but|with|under|over|inside|beside|near|on|above|through)\b/gi;
  let start = 0;
  let connector = 'root';
  let m;
  while ((m = re.exec(raw))) {
    const text = raw.slice(start, m.index).trim();
    if (text) clauses.push(clause(text, connector, start));
    connector = m[1].toLowerCase();
    start = re.lastIndex;
  }
  const tail = raw.slice(start).trim();
  if (tail) clauses.push(clause(tail, connector, start));
  return clauses.length ? clauses : (raw.trim() ? [clause(raw.trim(), 'root', 0)] : []);
}

function clause(text, connector, index) {
  return {
    text,
    connector,
    index,
    tokens: meaningfulTokens(text).slice(0, 16),
  };
}

function extractProperNouns(raw, matches) {
  const covered = new Set();
  for (const match of matches || []) {
    for (const phrase of match.matchedPhrases || [match.phrase]) {
      for (const token of meaningfulTokens(phrase)) covered.add(token.toLowerCase());
    }
  }
  const out = [];
  const re = /\b([A-Z][a-z0-9]+(?:\s+[A-Z][a-z0-9]+){0,3})\b/g;
  let m;
  while ((m = re.exec(raw))) {
    const phrase = m[1].trim();
    const tokens = meaningfulTokens(phrase);
    if (!tokens.length || tokens.every((t) => covered.has(t.toLowerCase()))) continue;
    if (m.index === 0 && tokens.length === 1 && !looksLikeNamedEntity(phrase, raw, m.index)) continue;
    out.push({
      phrase,
      index: m.index,
      kind: guessProperNounKind(raw, m.index),
      source: 'proper_noun',
      confidence: 0.64,
    });
  }
  return dedupeByPhrase(out).slice(0, 8);
}

function extractActionFrames(raw, objects) {
  const out = [];
  const objectSpans = objectSpansFromObjects(objects);
  for (const rule of ACTION_RULES) {
    const re = new RegExp(rule.re.source, `${rule.re.ignoreCase ? 'i' : ''}g`);
    let m;
    while ((m = re.exec(raw))) {
      const subject = nearestObject(objectSpans, raw, m.index, 'before') || nearestObject(objectSpans, raw, m.index, 'after');
      const target = nearestObject(objectSpans, raw, m.index + m[0].length, 'after');
      out.push({
        id: rule.id,
        phrase: m[0],
        index: m.index,
        subjectKind: subject?.kind || null,
        subjectPhrase: subject?.phrase || null,
        targetKind: target?.kind || null,
        targetPhrase: target?.phrase || null,
        relationKind: rule.relationKind || null,
        subjectModifiers: rule.subjectModifiers || [],
        featureBoosts: rule.featureBoosts || {},
        particles: rule.particles || [],
        source: 'action_frame',
        confidence: 0.76 + (subject ? 0.08 : 0) + (target ? 0.04 : 0),
      });
    }
  }
  return out.sort((a, b) => a.index - b.index).slice(0, 12);
}

function inferModelSlots({ lower, objects, properNouns, semanticHints, actionFrames }) {
  const slots = [];
  for (const obj of objects || []) {
    const isOpen = obj.sourceConcept?.startsWith('open_object');
    if (isOpen && (obj.confidence || 0) < 0.72) {
      slots.push(slot('object_shape', obj.phrase || obj.kind, obj.kind, 0.58));
    }
  }
  for (const noun of properNouns || []) {
    slots.push(slot('proper_noun_grounding', noun.phrase, noun.kind, noun.confidence));
  }
  if (/\b(like|in the style of|as if|dream of|feels like)\b/.test(lower)) {
    slots.push(slot('style_or_metaphor_grounding', 'figurative-language', 'style', 0.55));
  }
  if ((semanticHints || []).length === 0 && (objects || []).length > 4 && (actionFrames || []).length > 1) {
    slots.push(slot('composition_rerank', 'multi-object action layout', 'layout', 0.52));
  }
  return dedupeSlots(slots).slice(0, 8);
}

function slot(kind, phrase, target, confidence) {
  return { kind, phrase, target, confidence, backend: 'webgpu_or_worker_model' };
}

function objectSpansFromObjects(objects) {
  return (objects || [])
    .flatMap((obj) => [obj.phrase, obj.label, obj.kind].filter(Boolean).map((phrase) => ({
      kind: obj.kind,
      phrase: String(phrase),
      start: null,
      end: null,
      obj,
    })));
}

function nearestObject(spans, raw, index, side) {
  let best = null;
  let bestDistance = Infinity;
  const text = String(raw || '').toLowerCase();
  for (const span of spans) {
    const phrase = span.phrase.toLowerCase();
    if (!phrase || phrase.length < 2) continue;
    const re = new RegExp(`\\b${escapeRe(phrase)}\\b`, 'ig');
    let m;
    while ((m = re.exec(text))) {
      const start = m.index;
      const end = start + m[0].length;
      const ok = side === 'before' ? end <= index : start >= index;
      if (!ok) continue;
      const distance = side === 'before' ? index - end : start - index;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = span;
      }
    }
  }
  return best;
}

function findObject(objects, kind, phrase) {
  if (!kind && !phrase) return null;
  const p = String(phrase || '').toLowerCase();
  return (objects || []).find((obj) => (
    (kind && obj.kind === kind)
    || (p && String(obj.phrase || '').toLowerCase().includes(p))
    || (p && String(obj.label || '').toLowerCase().includes(p))
  )) || null;
}

function roleForObject(obj) {
  if (obj.tags?.includes('landmark')) return 'landmark';
  if (['creature'].includes(obj.assembly)) return 'actor';
  if (['vehicle', 'ship'].includes(obj.assembly)) return 'vehicle';
  if (['terminal', 'urban_block', 'house', 'industrial', 'sacred', 'tower'].includes(obj.assembly)) return 'structure';
  if (['room_set', 'furniture', 'lab'].includes(obj.assembly)) return 'interior';
  return obj.assembly || 'prop';
}

function firstMatch(raw, re) {
  const m = raw.match(re);
  return m ? m[0] : '';
}

function looksLikeNamedEntity(phrase, raw, index) {
  const before = raw.slice(Math.max(0, index - 12), index).toLowerCase();
  return /\b(in|at|near|from|like|called|named)\s*$/.test(before) || phrase.length > 3;
}

function guessProperNounKind(raw, index) {
  const before = raw.slice(Math.max(0, index - 16), index).toLowerCase();
  if (/\b(in|at|near|from)\s*$/.test(before)) return 'place';
  if (/\b(style of|like|by)\s*$/.test(before)) return 'style_reference';
  return 'entity';
}

function dedupeByPhrase(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = row.phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function dedupeSlots(slots) {
  const seen = new Set();
  const out = [];
  for (const s of slots) {
    const key = `${s.kind}:${s.phrase}:${s.target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

function escapeRe(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

function extractNegations(lower) {
  const negated = [];
  const re = /\b(no|not|without|avoid|forbidden|never)\s+([a-z0-9_-]+)/gi;
  let m;
  while ((m = re.exec(lower))) {
    negated.push(m[2].toLowerCase());
  }
  return negated;
}
