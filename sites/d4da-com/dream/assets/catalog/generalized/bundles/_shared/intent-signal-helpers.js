// intent-signal-helpers.js
//
// Tiny helpers for bundles to consume `node.params.intentSignals` —
// extracted from the friday.* bundle pattern so other rich bundles
// (news, billsplit, weather, commute, captions, voicememo, readlater,
// chat, eventinvite) can react to intent signals with a 1-line import.
//
// The signals shape (from intent-projector.js + intent-signals.js):
//   { mood: string[], density: "dense"|"sparse"|"normal",
//     viewScope: { mode: string, facets: string[] },
//     color: { word: string, rgb: [number,number,number] } | null,
//     colors?: Array<{ word, rgb }> }

export function readSignals(node) {
  return node?.params?.intentSignals || null;
}

// Bias a list-size limit by density + viewScope. Use this in synth
// fallbacks and bundle update() paths so "give me a dense brief" emits
// more items than "give me a quick summary".
export function pickListLimit(signals, { dense = 12, sparse = 4, compact = 6, detailed = 14, normal = 8 } = {}) {
  const density = String(signals?.density || "normal");
  const viewMode = String(signals?.viewScope?.mode || "default");
  if (density === "dense") return dense;
  if (density === "sparse") return sparse;
  if (viewMode === "compact") return compact;
  if (viewMode === "detailed") return detailed;
  return normal;
}

// Categorize moods into tone families bundles can use to vary visual
// presentation without consuming the full mood vocabulary.
export function moodTone(signals) {
  const moods = Array.isArray(signals?.mood) ? signals.mood : [];
  const isWarm = moods.includes("cozy") || moods.includes("peaceful") || moods.includes("magical");
  const isBold = moods.includes("epic") || moods.includes("vibrant") || moods.includes("energetic");
  const isMuted = moods.includes("austere") || moods.includes("eerie") || moods.includes("ancient") || moods.includes("apocalyptic");
  const isUrgent = moods.includes("urgent") || moods.includes("focused");
  if (isWarm) return "warm";
  if (isBold) return "bold";
  if (isMuted) return "muted";
  if (isUrgent) return "alert";
  return "neutral";
}

// Apply moodTone to a card root element via inline CSS variables. Bundles
// can call applyMoodToneCss(cardElement, moodTone(signals)) once in mount
// and the result cascades to descendants via CSS variables. Safe in
// recording-DOM (no-op when style isn't fully implemented).
export function applyMoodToneCss(el, tone) {
  if (!el || !el.style) return;
  switch (tone) {
    case "warm":
      el.style.setProperty?.("--accent", "var(--accent-warm, #f0a060)");
      el.style.opacity = "1";
      break;
    case "bold":
      el.style.setProperty?.("--accent", "var(--accent-bold, #ff5a87)");
      el.style.opacity = "1";
      break;
    case "muted":
      el.style.setProperty?.("--accent", "var(--text-muted, #708090)");
      el.style.opacity = "0.78";
      break;
    case "alert":
      el.style.setProperty?.("--accent", "var(--bad, #ff4040)");
      el.style.opacity = "1";
      break;
    default:
      el.style.setProperty?.("--accent", "");
      el.style.opacity = "1";
  }
}
