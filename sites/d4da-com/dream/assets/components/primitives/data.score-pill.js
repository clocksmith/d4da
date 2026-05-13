// data.score-pill: a single small pill rendering a score, percent, count, or
// rank. Standalone primitive so bundles can drop it into custom layouts (not
// just inside data.ranked-list). Tone is derived from the value or set
// explicitly.
//
// Param shape:
//   { value, max?, kind?: 'score'|'percent'|'count'|'rank',
//     tone?: 'up'|'down'|'neutral'|'auto', label?: string }

const TONE_STYLE = {
  up:      { color: "var(--ok, #54c77c)",  bg: "rgba(84, 199, 124, 0.18)" },
  down:    { color: "var(--err, #ef6a6a)", bg: "rgba(239, 106, 106, 0.18)" },
  neutral: { color: "var(--accent, #8aa6e0)", bg: "rgba(140, 168, 228, 0.18)" }
};

function autoTone(value, kind, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "neutral";
  if (kind === "rank") {
    if (n <= 3) return "up";
    if (n >= 10) return "down";
    return "neutral";
  }
  if (kind === "percent") {
    const pct = n <= 1 ? n : n / 100;
    if (pct >= 0.6) return "up";
    if (pct <= 0.3) return "down";
    return "neutral";
  }
  if (kind === "count") {
    return "neutral";
  }
  // score (0..1 or 0..max)
  const ceiling = Number.isFinite(Number(max)) ? Number(max) : 1;
  const norm = ceiling > 0 ? n / ceiling : n;
  if (norm >= 0.6) return "up";
  if (norm <= 0.3) return "down";
  return "neutral";
}

function format(value, kind, max) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (kind === "rank") return `#${Math.round(n)}`;
  if (kind === "percent") {
    const pct = n <= 1 ? n * 100 : n;
    return `${pct.toFixed(pct >= 100 ? 0 : 1)}%`;
  }
  if (kind === "count") return Math.round(n).toLocaleString();
  if (Number.isFinite(Number(max))) return `${n.toFixed(2)}/${Number(max).toFixed(0)}`;
  return n >= 100 ? Math.round(n).toString() : n.toFixed(2);
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const pill = doc.createElement("span");
    pill.className = "prim-score-pill";
    pill.style.display = "inline-flex";
    pill.style.alignItems = "center";
    pill.style.gap = "6px";
    pill.style.font = "600 12px/1 var(--font-b, system-ui, sans-serif)";
    pill.style.fontVariantNumeric = "tabular-nums";
    pill.style.padding = "3px 9px";
    pill.style.borderRadius = "999px";
    pill.style.letterSpacing = "0.01em";

    const labelEl = doc.createElement("span");
    labelEl.style.font = "500 10px/1 var(--font-b, system-ui, sans-serif)";
    labelEl.style.textTransform = "uppercase";
    labelEl.style.letterSpacing = "0.06em";
    labelEl.style.opacity = "0.78";
    pill.appendChild(labelEl);

    const valueEl = doc.createElement("span");
    pill.appendChild(valueEl);

    function render(p) {
      const kind = p?.kind || "score";
      const tone = (p?.tone && p.tone !== "auto") ? p.tone : autoTone(p?.value, kind, p?.max);
      const style = TONE_STYLE[tone] || TONE_STYLE.neutral;
      pill.style.color = style.color;
      pill.style.background = style.bg;

      if (p?.label) {
        labelEl.textContent = String(p.label);
        labelEl.hidden = false;
      } else {
        labelEl.hidden = true;
      }
      valueEl.textContent = format(p?.value, kind, p?.max);
    }

    render(params || {});
    root.appendChild(pill);

    return {
      update(next) { render(next || {}); },
      destroy() { pill.remove(); }
    };
  }
};
