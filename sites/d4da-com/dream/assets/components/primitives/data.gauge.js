// data.gauge: an arc or linear gauge for a single bounded value. Used for
// humidity, AQI, wind speed, pressure, battery, sentiment scores. Different
// from data.score-pill (which is an inline pill) and data.histogram (which
// is multiple bins).
//
// Param shape:
//   { value, min?: number, max?: number, label?, unit?,
//     kind?: 'arc'|'linear',         // default 'arc'
//     tone?: 'auto'|'up'|'down'|'neutral'|'highlight',
//     thresholds?: [{ at: number, tone: 'up'|'down'|'neutral'|'highlight' }] }

const SVG_NS = "http://www.w3.org/2000/svg";

const TONE_COLOR = {
  up: "var(--ok, #54c77c)",
  down: "var(--err, #ef6a6a)",
  highlight: "var(--accent, #8aa6e0)",
  neutral: "var(--fg-muted, rgba(140, 168, 228, 0.6))"
};

function clamp(n, lo, hi) {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function deriveTone(value, min, max, thresholds) {
  if (Array.isArray(thresholds) && thresholds.length) {
    const sorted = thresholds.slice().sort((a, b) => Number(a.at) - Number(b.at));
    let last = "neutral";
    for (const t of sorted) {
      if (Number(value) >= Number(t.at)) last = t.tone || last;
      else break;
    }
    return last;
  }
  // Default: tone by quartile within range.
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return "neutral";
  const norm = (clamp(value, min, max) - min) / span;
  if (norm < 0.25) return "down";
  if (norm > 0.75) return "up";
  return "neutral";
}

function fmtValue(value, unit) {
  if (!Number.isFinite(Number(value))) return "—";
  const n = Number(value);
  return `${(n >= 100 ? Math.round(n) : Number(n.toFixed(1)))}${unit ? ` ${unit}` : ""}`;
}

function arcPath(cx, cy, r, startAngle, endAngle) {
  const start = polar(cx, cy, r, endAngle);
  const end = polar(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? 0 : 1;
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

function polar(cx, cy, r, angle) {
  const rad = ((angle - 180) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("div");
    wrap.className = "prim-gauge";
    wrap.style.display = "grid";
    wrap.style.gap = "6px";
    wrap.style.color = "var(--fg, #e9eef7)";

    const valueEl = doc.createElement("div");
    valueEl.className = "prim-gauge__value";
    valueEl.style.font = "700 22px/1 var(--font-a, system-ui, sans-serif)";
    valueEl.style.fontVariantNumeric = "tabular-nums";
    valueEl.style.textAlign = "center";

    const labelEl = doc.createElement("div");
    labelEl.className = "prim-gauge__label";
    labelEl.style.font = "500 11px/1 var(--font-b, system-ui, sans-serif)";
    labelEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    labelEl.style.textTransform = "uppercase";
    labelEl.style.letterSpacing = "0.06em";
    labelEl.style.textAlign = "center";

    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "prim-gauge__svg");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.style.display = "block";
    svg.style.width = "100%";
    svg.style.maxWidth = "180px";
    svg.style.margin = "0 auto";

    const trackPath = doc.createElementNS(SVG_NS, "path");
    trackPath.setAttribute("fill", "none");
    trackPath.setAttribute("stroke", "rgba(140, 168, 228, 0.12)");
    trackPath.setAttribute("stroke-linecap", "round");
    svg.appendChild(trackPath);

    const fillPath = doc.createElementNS(SVG_NS, "path");
    fillPath.setAttribute("fill", "none");
    fillPath.setAttribute("stroke", "currentColor");
    fillPath.setAttribute("stroke-linecap", "round");
    svg.appendChild(fillPath);

    const linearTrack = doc.createElement("div");
    linearTrack.style.position = "relative";
    linearTrack.style.height = "10px";
    linearTrack.style.borderRadius = "999px";
    linearTrack.style.background = "rgba(140, 168, 228, 0.12)";
    const linearFill = doc.createElement("div");
    linearFill.style.position = "absolute";
    linearFill.style.top = "0";
    linearFill.style.left = "0";
    linearFill.style.bottom = "0";
    linearFill.style.borderRadius = "999px";
    linearTrack.appendChild(linearFill);

    function clear() { while (wrap.firstChild) wrap.removeChild(wrap.firstChild); }

    function render(p) {
      clear();
      const min = Number.isFinite(Number(p?.min)) ? Number(p.min) : 0;
      const max = Number.isFinite(Number(p?.max)) ? Number(p.max) : 100;
      const value = Number(p?.value);
      const validValue = Number.isFinite(value);
      const norm = validValue ? clamp((value - min) / (max - min), 0, 1) : 0;
      const tone = (p?.tone && p.tone !== "auto") ? p.tone : deriveTone(value, min, max, p?.thresholds);
      const accent = TONE_COLOR[tone] || TONE_COLOR.neutral;

      labelEl.textContent = String(p?.label || "");
      labelEl.hidden = !p?.label;
      valueEl.textContent = validValue ? fmtValue(value, p?.unit) : "—";
      valueEl.style.color = validValue ? "var(--fg, #e9eef7)" : "var(--fg-muted, rgba(233, 238, 247, 0.55))";

      if (p?.kind === "linear") {
        wrap.appendChild(labelEl);
        wrap.appendChild(linearTrack);
        wrap.appendChild(valueEl);
        linearFill.style.width = `${(norm * 100).toFixed(2)}%`;
        linearFill.style.background = accent;
      } else {
        // arc gauge
        const w = 180;
        const h = 100;
        const cx = w / 2;
        const cy = h - 6;
        const r = 78;
        const stroke = 12;
        svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
        svg.setAttribute("height", String(h));
        trackPath.setAttribute("stroke-width", String(stroke));
        fillPath.setAttribute("stroke-width", String(stroke));
        trackPath.setAttribute("d", arcPath(cx, cy, r, 0, 180));
        fillPath.setAttribute("d", arcPath(cx, cy, r, 0, Math.max(1, 180 * norm)));
        svg.style.color = accent;
        wrap.appendChild(svg);
        wrap.appendChild(valueEl);
        if (p?.label) wrap.appendChild(labelEl);
      }
    }

    render(params || {});
    root.appendChild(wrap);

    return {
      update(next) { render(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
