const TONES = [
  'crystalline', 'ember', 'lunar', 'rainwashed',
  'copper', 'velvet', 'bone', 'neon',
  'tidal', 'obsidian', 'saffron', 'glacial',
  'mossy', 'electric', 'ivory', 'feral',
];

const SUBJECTS = [
  'citadel', 'reef', 'market', 'orchard',
  'monastery', 'airship', 'labyrinth', 'observatory',
  'carnival', 'glacier', 'foundry', 'temple',
  'lighthouse', 'caravan', 'library', 'station',
];

const VERBS = [
  'crowns', 'shelters', 'pierces', 'encircles',
  'reflects', 'awakens', 'fractures', 'haunts',
  'anchors', 'floods', 'suspends', 'carves',
  'guards', 'transforms', 'illuminates', 'unravels',
];

const MATERIALS = [
  'marble', 'chrome', 'cedar', 'quartz',
  'silk', 'paper', 'glass', 'sandstone',
  'iron', 'jade', 'wicker', 'porcelain',
  'amber', 'granite', 'pearl', 'charcoal',
];

const SETTINGS = [
  'canyon', 'tundra', 'lagoon', 'desert',
  'skyline', 'cave', 'meadow', 'asteroid',
  'harbor', 'palace', 'jungle', 'savanna',
  'delta', 'crater', 'valley', 'void',
];

const RELATIONS = [
  'beneath', 'above', 'beside', 'within',
  'beyond', 'across', 'amid', 'against',
  'around', 'under', 'near', 'through',
  'behind', 'before', 'inside', 'outside',
];

const PHENOMENA = [
  'aurora', 'monsoon', 'eclipse', 'comet',
  'thunder', 'mirage', 'snowstorm', 'starlight',
  'magma', 'frost', 'blossom', 'hologram',
  'waterfall', 'lightning', 'nebula', 'pollen',
];

const FEELINGS = [
  'solitude', 'ceremony', 'danger', 'wonder',
  'sorrow', 'triumph', 'silence', 'urgency',
  'reverence', 'melancholy', 'delight', 'mystery',
  'tension', 'serenity', 'defiance', 'memory',
];

export const RANDOM_INTENT_PROMPTS = Object.freeze(buildPrompts());

let promptBag = [];

export function randomIntentPrompt(rng = Math.random) {
  if (!promptBag.length) promptBag = shuffledIndices(RANDOM_INTENT_PROMPTS.length, rng);
  return RANDOM_INTENT_PROMPTS[promptBag.pop()];
}

export function validateRandomIntentPrompts(prompts = RANDOM_INTENT_PROMPTS) {
  const seen = new Set();
  const errors = [];
  prompts.forEach((prompt, index) => {
    const words = prompt.trim().split(/\s+/);
    const lower = words.map((w) => w.toLowerCase());
    const unique = new Set(lower);
    if (words.length !== 8) errors.push(`prompt ${index} has ${words.length} words`);
    if (unique.size !== words.length) errors.push(`prompt ${index} repeats a word: ${prompt}`);
    if (seen.has(prompt)) errors.push(`duplicate prompt: ${prompt}`);
    seen.add(prompt);
  });
  if (prompts.length !== 256) errors.push(`expected 256 prompts, got ${prompts.length}`);
  return { ok: errors.length === 0, errors };
}

function buildPrompts() {
  const rows = [];
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      rows.push([
        TONES[i],
        SUBJECTS[j],
        VERBS[(i + j) % 16],
        MATERIALS[(i * 3 + j) % 16],
        SETTINGS[(i + j * 5) % 16],
        RELATIONS[(i * 7 + j) % 16],
        PHENOMENA[(i * 11 + j * 3) % 16],
        FEELINGS[(i * 13 + j * 5) % 16],
      ].join(' '));
    }
  }
  return rows;
}

function shuffledIndices(length, rng) {
  const out = Array.from({ length }, (_, i) => i);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
