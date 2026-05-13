// intent-signals.js
//
// Lightweight regex-based extraction of categorical signals from intent
// text — patterned on grid/dream sceneprops.js. The projector calls these
// to enrich the TaskContract with mood, density, color, and view-scope
// vectors that downstream stages (theme selector, compose profile,
// renderer) can branch on.
//
// All detectors are pure functions of the input text. They return null,
// empty arrays, or "normal" defaults rather than throwing — the projector
// itself is responsible for shape validation.

const MOOD_PATTERNS = [
  ["eerie",       /\b(eerie|spooky|haunted|ominous|sinister|creepy|unsettling)\b/i],
  ["peaceful",    /\b(peaceful|serene|tranquil|calm|quiet|gentle|soft|relaxing|chill)\b/i],
  ["epic",        /\b(epic|grand|monumental|vast|sweeping|cinematic|dramatic|huge|legendary)\b/i],
  ["magical",     /\b(magical|enchanted|mystical|fae|fairy|otherworldly|surreal|whimsical|dreamy)\b/i],
  ["cozy",        /\b(cozy|cosy|warm|inviting|homely|comforting|intimate|snug|hygge)\b/i],
  ["ancient",     /\b(ancient|old|forgotten|primordial|weathered|crumbling|antique|historic)\b/i],
  ["futuristic",  /\b(futuristic|sci-fi|sci fi|hi-tech|hightech|alien|cyberpunk|cyber|vaporwave|neon|space-age)\b/i],
  ["medieval",    /\b(medieval|gothic|fantasy|baroque|cathedral|knight|castle)\b/i],
  ["apocalyptic", /\b(post-apocalyptic|post apocalyptic|apocalypse|wasteland|dystopian|ruined|abandoned)\b/i],
  ["vibrant",     /\b(vibrant|saturated|vivid|colorful|psychedelic|bright|playful|fun|joyful)\b/i],
  ["austere",     /\b(monochrome|noir|grayscale|stark|minimal|minimalist|austere|spartan|brutalist)\b/i],
  ["urgent",      /\b(urgent|asap|right now|emergency|immediately|critical|deadline)\b/i],
  ["focused",     /\b(focus|focused|deep work|no distractions|quiet mode|do not disturb)\b/i],
  ["energetic",   /\b(energetic|hype|pumped|high energy|active|lively)\b/i]
];

const DENSITY_DENSE   = /\b(dense|thick|crowded|packed|teeming|swarming|hundreds of|thousands of|tons of|lots of|many|all of|everything|comprehensive|exhaustive|full)\b/i;
const DENSITY_SPARSE  = /\b(sparse|few|scattered|barren|lonely|deserted|minimal|minimalist|just a few|short list|small number|top \d+|just the top|brief|quick|tldr|tl;dr|summary)\b/i;

const VIEW_COMPACT     = /\b(compact|brief|tldr|tl;dr|just the (?:bottom line|essentials|gist)|one-liner|summary|short|terse|condensed)\b/i;
const VIEW_DETAILED    = /\b(detailed|deep dive|full picture|in depth|thorough|comprehensive|everything you (?:know|have)|all the details|expanded)\b/i;
const VIEW_OVERHEAD    = /\b(overview|bird'?s eye|high level|at a glance|dashboard|map of)\b/i;
const VIEW_FOCAL       = /\b(zoom in|zoom into|focus on|just the|only the|specifically)\b/i;

const COLOR_WORDS = {
  red:      [1.0, 0.32, 0.28],
  crimson:  [0.95, 0.18, 0.22],
  pink:     [1.0, 0.6, 0.78],
  magenta:  [1.0, 0.25, 0.85],
  purple:   [0.62, 0.32, 0.98],
  violet:   [0.6, 0.4, 0.95],
  indigo:   [0.32, 0.32, 0.78],
  blue:     [0.32, 0.55, 1.0],
  cyan:     [0.3, 0.95, 1.0],
  teal:     [0.18, 0.72, 0.72],
  green:    [0.32, 0.85, 0.4],
  emerald:  [0.18, 0.78, 0.38],
  yellow:   [1.0, 0.92, 0.32],
  golden:   [1.0, 0.78, 0.28],
  gold:     [1.0, 0.78, 0.28],
  amber:    [1.0, 0.65, 0.18],
  orange:   [1.0, 0.55, 0.2],
  white:    [0.95, 0.95, 0.98],
  silver:   [0.78, 0.82, 0.88],
  black:    [0.05, 0.05, 0.07],
  bronze:   [0.72, 0.45, 0.22],
  copper:   [0.78, 0.42, 0.2],
  navy:     [0.1, 0.18, 0.45]
};

export function detectMood(text) {
  const t = String(text || "");
  if (!t) return [];
  const moods = [];
  const seen = new Set();
  for (const [name, regex] of MOOD_PATTERNS) {
    if (regex.test(t) && !seen.has(name)) {
      moods.push(name);
      seen.add(name);
    }
  }
  return moods;
}

export function detectDensity(text) {
  const t = String(text || "");
  if (!t) return "normal";
  if (DENSITY_DENSE.test(t)) return "dense";
  if (DENSITY_SPARSE.test(t)) return "sparse";
  return "normal";
}

export function detectColors(text) {
  const t = String(text || "").toLowerCase();
  if (!t) return [];
  const out = [];
  const seen = new Set();
  for (const [word, color] of Object.entries(COLOR_WORDS)) {
    const re = new RegExp(`\\b${word}\\b`);
    if (re.test(t) && !seen.has(word)) {
      out.push({ word, rgb: color });
      seen.add(word);
    }
  }
  return out;
}

export function detectPrimaryColor(text) {
  const colors = detectColors(text);
  return colors.length ? colors[0] : null;
}

export function detectViewScope(text) {
  const t = String(text || "");
  if (!t) return { mode: "default", facets: [] };
  const facets = [];
  if (VIEW_COMPACT.test(t)) facets.push("compact");
  if (VIEW_DETAILED.test(t)) facets.push("detailed");
  if (VIEW_OVERHEAD.test(t)) facets.push("overhead");
  if (VIEW_FOCAL.test(t)) facets.push("focal");
  // Pick the most specific mode. detailed beats compact when both fire
  // (e.g. "compact detailed view" — detailed wins as the more concrete
  // verbal request); focal beats overhead.
  let mode = "default";
  if (facets.includes("detailed")) mode = "detailed";
  else if (facets.includes("compact")) mode = "compact";
  else if (facets.includes("focal")) mode = "focal";
  else if (facets.includes("overhead")) mode = "overhead";
  return { mode, facets };
}

export function extractIntentSignals(text) {
  return {
    mood: detectMood(text),
    density: detectDensity(text),
    color: detectPrimaryColor(text),
    colors: detectColors(text),
    viewScope: detectViewScope(text)
  };
}

export const SIGNAL_VOCAB = Object.freeze({
  moods: Object.freeze(MOOD_PATTERNS.map(([name]) => name)),
  densities: Object.freeze(["dense", "sparse", "normal"]),
  colors: Object.freeze(Object.keys(COLOR_WORDS)),
  viewModes: Object.freeze(["default", "compact", "detailed", "focal", "overhead"])
});
