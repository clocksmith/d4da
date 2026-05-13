// data.sparkline: a compact SVG line / area / bar chart for inline trend
// display inside a card. No axes, no labels — just the shape of a series.
// Used by datastory, portfolio, dailybriefing, expense, habit, podcast, and
// anywhere a tile wants a "since last week" thumbnail.

const SVG_NS = "http://www.w3.org/2000/svg";

function clamp(n, lo, hi) {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function normalizeValues(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const v of raw) {
    const n = Number(v);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function computeBounds(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.05 : 1;
    return { min: min - pad, max: max + pad };
  }
  return { min, max };
}

function pointPath(values, w, h, padX, padY) {
  if (!values.length) return "";
  if (values.length === 1) {
    const x = w / 2;
    const y = h / 2;
    return `M${x},${y} L${x},${y}`;
  }
  const { min, max } = computeBounds(values);
  const span = max - min;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;
  const dx = innerW / (values.length - 1);
  let d = "";
  for (let i = 0; i < values.length; i++) {
    const x = padX + dx * i;
    const norm = (values[i] - min) / span;
    const y = padY + innerH - clamp(norm, 0, 1) * innerH;
    d += (i === 0 ? "M" : " L") + x.toFixed(2) + "," + y.toFixed(2);
  }
  return d;
}

function areaPath(values, w, h, padX, padY) {
  const line = pointPath(values, w, h, padX, padY);
  if (!line) return "";
  const lastX = (w - padX);
  const baselineY = (h - padY);
  return line + ` L${lastX.toFixed(2)},${baselineY.toFixed(2)} L${padX.toFixed(2)},${baselineY.toFixed(2)} Z`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "prim-sparkline");
    svg.style.display = "block";
    svg.style.width = "100%";
    svg.style.overflow = "visible";

    const area = doc.createElementNS(SVG_NS, "path");
    area.setAttribute("fill", "currentColor");
    area.setAttribute("fill-opacity", "0.18");
    svg.appendChild(area);

    const line = doc.createElementNS(SVG_NS, "path");
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "currentColor");
    line.setAttribute("stroke-width", "1.6");
    line.setAttribute("stroke-linejoin", "round");
    line.setAttribute("stroke-linecap", "round");
    svg.appendChild(line);

    const barsGroup = doc.createElementNS(SVG_NS, "g");
    barsGroup.setAttribute("class", "prim-sparkline__bars");
    svg.appendChild(barsGroup);

    function render(p) {
      const values = normalizeValues(p?.values);
      const kind = p?.kind === "bar" ? "bar" : "line";
      const w = Number.isFinite(Number(p?.width)) ? Math.max(40, Number(p.width)) : 160;
      const h = Number.isFinite(Number(p?.height)) ? Math.max(20, Number(p.height)) : 36;
      const padX = 2;
      const padY = 4;
      const color = p?.color || "var(--accent, #8aa6e0)";
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.setAttribute("height", String(h));
      svg.style.color = color;

      while (barsGroup.firstChild) barsGroup.removeChild(barsGroup.firstChild);

      if (!values.length) {
        line.setAttribute("d", "");
        area.setAttribute("d", "");
        const note = doc.createElementNS(SVG_NS, "text");
        note.setAttribute("x", String(w / 2));
        note.setAttribute("y", String(h / 2 + 3));
        note.setAttribute("text-anchor", "middle");
        note.setAttribute("font-size", "11");
        note.setAttribute("fill", "var(--fg-muted, rgba(233, 238, 247, 0.5))");
        note.textContent = "no data";
        barsGroup.appendChild(note);
        return;
      }

      if (kind === "bar") {
        line.setAttribute("d", "");
        area.setAttribute("d", "");
        const { min, max } = computeBounds(values);
        const span = max - min;
        const slot = (w - padX * 2) / values.length;
        const barW = Math.max(1, slot * 0.7);
        const innerH = h - padY * 2;
        for (let i = 0; i < values.length; i++) {
          const norm = (values[i] - min) / span;
          const barH = clamp(norm, 0, 1) * innerH;
          const x = padX + slot * i + (slot - barW) / 2;
          const y = padY + innerH - barH;
          const rect = doc.createElementNS(SVG_NS, "rect");
          rect.setAttribute("x", x.toFixed(2));
          rect.setAttribute("y", y.toFixed(2));
          rect.setAttribute("width", barW.toFixed(2));
          rect.setAttribute("height", Math.max(1, barH).toFixed(2));
          rect.setAttribute("fill", "currentColor");
          rect.setAttribute("rx", "1.5");
          barsGroup.appendChild(rect);
        }
      } else {
        line.setAttribute("d", pointPath(values, w, h, padX, padY));
        area.setAttribute("d", areaPath(values, w, h, padX, padY));
      }
    }

    render(params || {});
    root.appendChild(svg);

    return {
      update(next) { render(next || {}); },
      destroy() { svg.remove(); }
    };
  }
};
