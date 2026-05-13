import { OPEN_OBJECT_ASSEMBLY_RULES } from './world-object-rules.js';
import { meaningfulTokens } from './util.js';

export const OPEN_OBJECT_LEXICON_VERSION = 'grid.open-object-lexicon.v1';

const MAX_OPEN_OBJECTS = 10;

const HARD_STOPS = new Set([
  'the', 'a', 'an', 'and', 'or', 'with', 'without', 'of', 'in', 'on', 'at',
  'to', 'for', 'from', 'by', 'as', 'this', 'that', 'these', 'those', 'into',
  'onto', 'through', 'under', 'over', 'above', 'below', 'beside', 'near',
  'next', 'behind', 'before', 'inside', 'outside', 'around', 'between',
  'while', 'then', 'but', 'when', 'where', 'after', 'during',
  'circle', 'circles', 'circling', 'orbit', 'orbits', 'orbiting',
  'front', 'back', 'left', 'right', 'view', 'scene', 'world', 'landscape',
  'shot', 'angle', 'style', 'mood', 'reference', 'image', 'audio', 'make',
  'create', 'show', 'render', 'build', 'place', 'put', 'set', 'there',
  'perform', 'learn', 'teach', 'work', 'display', 'explore',
  'chase', 'chasing', 'pursue', 'pursuing', 'follow', 'following',
  'strike', 'strikes', 'struck', 'burn', 'burning', 'explode',
  'exploding', 'collapse', 'collapsing', 'crash', 'crashing',
  'wait', 'waits', 'waiting', 'queue', 'queues', 'queuing', 'standing',
  'serve', 'serves', 'served', 'serving', 'carry', 'carries', 'carrying',
  'hold', 'holds', 'holding', 'wear', 'wearing', 'watch', 'watching',
  'ticket', 'tickets',
  'ghibli', 'miyazaki', 'noir', 'bauhaus', 'deco', 'vaporwave',
  'synthwave', 'retrowave', 'solarpunk', 'watercolor', 'watercolour',
  'some', 'many', 'few', 'several', 'single', 'one', 'two', 'three', 'four',
  'five', 'six', 'seven', 'eight', 'nine', 'rows', 'row',
  'full', 'empty', 'packed', 'crowded',
]);

const SCENE_WORDS = new Set([
  'forest', 'woods', 'jungle', 'desert', 'mountain', 'ridge', 'hill',
  'hillside', 'field', 'meadow', 'coast', 'beach', 'ocean', 'sea', 'lake',
  'river', 'cave', 'cavern', 'underwater', 'void', 'room', 'interior',
  'city', 'street', 'alley', 'road', 'sky', 'cloud', 'clouds', 'fog',
  'rain', 'snow', 'storm', 'mist', 'misty', 'sunset', 'sunrise', 'dusk', 'dawn', 'noon',
  'night', 'midnight', 'moonlight', 'moonlit', 'starry', 'stars',
  'lightning', 'thunder', 'thunderbolt', 'rainy', 'rainwashed', 'stormy',
]);

const MODIFIER_WORDS = new Set([
  'old', 'new', 'ancient', 'modern', 'futuristic', 'medieval', 'gothic',
  'biomechanical', 'organic', 'ornate', 'plain',
  'ruined', 'broken', 'rusted', 'sunken', 'crashed', 'floating', 'giant',
  'tiny', 'small', 'large', 'tall', 'wide', 'narrow', 'spiral', 'curved',
  'tilted', 'leaning', 'buried', 'submerged', 'glowing', 'neon', 'warm',
  'cold', 'dark', 'bright', 'wet', 'dry', 'snowy', 'icy', 'burning',
  'wooden', 'stone', 'metal', 'metallic', 'glass', 'concrete', 'brick',
  'marble', 'golden', 'red', 'crimson', 'pink', 'magenta', 'purple',
  'lavender', 'violet', 'indigo', 'blue', 'cyan', 'teal', 'green', 'emerald',
  'yellow', 'gold', 'amber', 'orange', 'white', 'silver', 'black',
  'bronze', 'brass', 'copper', 'shopping', 'wind', 'control', 'air', 'hot',
]);

const MODIFIER_TO_OBJECT_MOD = new Map([
  ['broken', 'broken'],
  ['rusted', 'rusted'],
  ['sunken', 'sunken'],
  ['submerged', 'submerged'],
  ['crashed', 'crashed'],
  ['floating', 'floating'],
  ['giant', 'giant'],
  ['tiny', 'tiny'],
  ['glowing', 'glowing'],
  ['neon', 'glowing'],
  ['wooden', 'wooden'],
  ['stone', 'stone'],
  ['metal', 'metal'],
  ['metallic', 'metal'],
  ['glass', 'glass'],
  ['brass', 'metal'],
  ['ancient', 'ancient'],
  ['ruined', 'ruined'],
  ['burning', 'burning'],
  ['wet', 'wet'],
  ['snowy', 'snowy'],
]);

const COLOR_WORDS = new Set([
  'red', 'crimson', 'pink', 'magenta', 'purple', 'violet', 'indigo', 'blue',
  'cyan', 'teal', 'green', 'emerald', 'yellow', 'golden', 'gold', 'amber',
  'orange', 'white', 'silver', 'black', 'bronze', 'brass', 'copper', 'lavender',
]);

const ASSEMBLY_RULES = OPEN_OBJECT_ASSEMBLY_RULES;

export function inferOpenObjects(text, { matches = [], existingObjects = [] } = {}) {
  const lower = String(text || '').toLowerCase();
  const tokens = tokensWithPositions(lower);
  const coveredSpans = coveredMatchSpans(lower, matches);
  const existingKeys = new Set((existingObjects || []).flatMap((obj) => [
    normalizeHead(obj.kind),
    ...meaningfulTokens(`${obj.label || ''} ${obj.phrase || ''}`).map(normalizeHead),
  ]).filter(Boolean));
  const out = [];
  const seen = new Set();

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const head = normalizeHead(token.value);
    if (!isCandidateHead(head, token, coveredSpans)) continue;
    if (head === 'studio' && normalizeHead(tokens[i + 1]?.value) === 'ghibli') continue;
    if (existingKeys.has(head)) continue;

    const phraseInfo = expandObjectPhrase(tokens, i, coveredSpans);
    if (!phraseInfo) continue;
    const classified = classifyOpenPhrase(phraseInfo.phrase, head, phraseInfo.tokens);
    if (!classified) continue;

    const key = `${classified.kind}:${classified.assembly}:${phraseInfo.phrase}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      id: `open:${classified.kind}:${i}`,
      label: titleCase(phraseInfo.phrase),
      kind: classified.kind,
      assembly: classified.assembly,
      conceptPath: ['open_object', classified.assembly, classified.kind],
      sourceConcept: `open_object:${classified.assembly}`,
      phrase: phraseInfo.phrase,
      count: inferCountAround(tokens, i),
      color: inferColor(phraseInfo.tokens),
      modifiers: inferOpenModifiers(phraseInfo.tokens),
      tags: [...new Set(['open-object', ...classified.tags])],
      confidence: classified.confidence,
      index: token.index,
    });
  }

  return out
    .sort((a, b) => b.confidence - a.confidence || a.index - b.index)
    .slice(0, MAX_OPEN_OBJECTS)
    .sort((a, b) => a.index - b.index);
}

export function classifyOpenPhrase(phrase, head = null, rawTokens = null) {
  const tokens = (rawTokens || meaningfulTokens(phrase)).map(normalizeHead).filter(Boolean);
  const h = normalizeHead(head || tokens[tokens.length - 1]);
  if (!h) return null;
  for (const r of ASSEMBLY_RULES) {
    if (tokens.some((token) => r.words.has(token)) || r.suffixes.some((suffix) => h.endsWith(suffix))) {
      return {
        kind: h,
        assembly: r.assembly,
        tags: r.tags,
        confidence: 0.74 + Math.min(0.18, tokens.length * 0.03 + (r.words.has(h) ? 0.08 : 0)),
      };
    }
  }
  return {
    kind: h,
    assembly: fallbackAssembly(h, tokens),
    tags: ['open'],
    confidence: 0.58 + Math.min(0.12, tokens.length * 0.025),
  };
}


function tokensWithPositions(lower) {
  const out = [];
  const re = /[a-z0-9][a-z0-9'-]*/g;
  let m;
  while ((m = re.exec(lower))) out.push({ value: m[0].replace(/'/g, ''), index: m.index, end: m.index + m[0].length });
  return out;
}

function coveredMatchSpans(lower, matches) {
  const spans = [];
  for (const match of matches || []) {
    for (const phrase of match.matchedPhrases || [match.phrase, match.canonicalPhrase]) {
      const p = String(phrase || '').toLowerCase();
      if (!p || p.length < 3) continue;
      const re = new RegExp(`\\b${escapeRe(p)}\\b`, 'g');
      let m;
      while ((m = re.exec(lower))) spans.push([m.index, m.index + m[0].length]);
    }
  }
  return spans;
}

function isCandidateHead(head, token, coveredSpans) {
  if (!head || head.length < 3) return false;
  if (isCovered(token, coveredSpans)) return false;
  if (HARD_STOPS.has(head) || SCENE_WORDS.has(head)) return false;
  if (COLOR_WORDS.has(head)) return false;
  if (MODIFIER_WORDS.has(head) && !isKnownObjectWord(head)) return false;
  return true;
}

function expandObjectPhrase(tokens, headIndex, coveredSpans) {
  const phraseTokens = [tokens[headIndex].value];
  for (let j = headIndex - 1; j >= Math.max(0, headIndex - 3); j--) {
    const token = tokens[j];
    const normalized = normalizeHead(token.value);
    if (isCovered(token, coveredSpans) || HARD_STOPS.has(normalized) || SCENE_WORDS.has(normalized)) break;
    if (!MODIFIER_WORDS.has(normalized) && !isKnownObjectWord(normalized)) break;
    phraseTokens.unshift(token.value);
  }
  const normalizedTokens = phraseTokens.map(normalizeHead).filter(Boolean);
  const phrase = phraseTokens.join(' ').trim();
  if (!phrase || normalizedTokens.every((token) => MODIFIER_WORDS.has(token))) return null;
  return { phrase, tokens: normalizedTokens };
}

function inferCountAround(tokens, index) {
  const prev = tokens[index - 1]?.value;
  if (/^[2-9]$/.test(prev || '')) return Number(prev);
  const counts = { two: 2, pair: 2, twin: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  return counts[prev] || 1;
}

function inferColor(tokens) {
  return tokens.find((token) => COLOR_WORDS.has(token)) || null;
}

function inferOpenModifiers(tokens) {
  const out = [];
  for (const token of tokens) {
    const mod = MODIFIER_TO_OBJECT_MOD.get(token);
    if (mod && !out.includes(mod)) out.push(mod);
  }
  return out;
}

function fallbackAssembly(head, tokens) {
  if (head.endsWith('arium')) return 'room_set';
  if (head.endsWith('room') || head.endsWith('hall') || head.endsWith('court')) return 'room_set';
  if (head.endsWith('house')) return 'house';
  if (head.endsWith('tower') || head.endsWith('mast')) return 'tower';
  if (head.endsWith('gate') || head.endsWith('door')) return 'gate';
  if (head.endsWith('ship') || head.endsWith('boat')) return 'ship';
  if (head.endsWith('craft') || head.endsWith('mobile')) return 'vehicle';
  if (head.endsWith('scope') || head.endsWith('meter') || head.endsWith('phone') || head.endsWith('light')) return 'machine';
  if (tokens.some((token) => ['wooden', 'chair', 'table', 'desk'].includes(token))) return 'furniture';
  return 'prop';
}

function isKnownObjectWord(token) {
  const normalized = normalizeHead(token);
  return ASSEMBLY_RULES.some((r) => r.words.has(normalized) || r.suffixes.some((suffix) => normalized.endsWith(suffix)));
}

function isCovered(token, spans) {
  return spans.some(([start, end]) => token.index >= start && token.end <= end);
}

function normalizeHead(token) {
  const t = String(token || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!t) return '';
  if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`;
  if (/(ches|shes|xes|zes|sses)$/.test(t) && t.length > 5) return t.slice(0, -2);
  if (t.endsWith('s') && t.length > 3 && !/(ss|us|is)$/.test(t)) return t.slice(0, -1);
  return t;
}

function titleCase(phrase) {
  return String(phrase || '').replace(/\b[a-z]/g, (m) => m.toUpperCase());
}

function escapeRe(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}
