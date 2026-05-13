// data.histogram: bar chart with per-bin labels. Different from data.sparkline
// (which is unlabeled inline trend) — this surfaces a *distribution* with bin
// names visible. Used for datastory categorical breakdowns, decision vote
// tallies, expense-by-category, news topic mix, podcast genre split.
//
// Param shape:
//   { bins: [{ label: string, value: number, tone?: 'up'|'down'|'neutral'|'highlight' }],
//     orientation?: 'horizontal'|'vertical',  // default 'horizontal'
//     showValues?: boolean,                    // default true
//     valueFormat?: 'number'|'percent'|'count',
//     emptyMessage?: string }

const TONE_COLOR = {
  up: "var(--ok, #54c77c)",
  down: "var(--err, #ef6a6a)",
  highlight: "var(--accent, #8aa6e0)",
  neutral: "rgba(140, 168, 228, 0.6)"
};

function normalizeBins(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const b of raw) {
    if (b == null) continue;
    if (typeof b === "object") {
      const label = String(b.label ?? b.name ?? b.id ?? "").trim();
      const v = Number(b.value);
      if (!label || !Number.isFinite(v)) continue;
      const tone = TONE_COLOR[b.tone] ? b.tone : "neutral";
      out.push({ label, value: v, tone });
    }
  }
  return out;
}

function formatValue(v, fmt) {
  if (!Number.isFinite(v)) return "—";
  if (fmt === "percent") return `${(v * (v <= 1 ? 100 : 1)).toFixed(1)}%`;
  if (fmt === "count") return Math.round(v).toLocaleString();
  return v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(2);
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("div");
    wrap.className = "prim-histogram";
    wrap.style.display = "grid";
    wrap.style.gap = "6px";
    wrap.style.color = "var(--fg, #e9eef7)";

    const empty = doc.createElement("div");
    empty.className = "prim-histogram__empty";
    empty.style.padding = "8px 0";
    empty.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    empty.style.fontStyle = "italic";
    empty.style.fontSize = "13px";

    function buildHorizontalRow(bin, max, showValues, fmt) {
      const row = doc.createElement("div");
      row.className = "prim-histogram__row";
      row.style.display = "grid";
      row.style.gridTemplateColumns = "minmax(80px, 1fr) 3fr auto";
      row.style.alignItems = "center";
      row.style.gap = "10px";

      const label = doc.createElement("span");
      label.style.font = "500 12px/1.2 var(--font-b, system-ui, sans-serif)";
      label.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.78))";
      label.style.whiteSpace = "nowrap";
      label.style.overflow = "hidden";
      label.style.textOverflow = "ellipsis";
      label.textContent = bin.label;
      row.appendChild(label);

      const track = doc.createElement("div");
      track.style.position = "relative";
      track.style.height = "10px";
      track.style.borderRadius = "999px";
      track.style.background = "rgba(140, 168, 228, 0.08)";
      const bar = doc.createElement("div");
      bar.style.position = "absolute";
      bar.style.inset = "0";
      bar.style.borderRadius = "999px";
      const pct = max > 0 ? Math.max(0, Math.min(1, bin.value / max)) : 0;
      bar.style.width = `${(pct * 100).toFixed(2)}%`;
      bar.style.background = TONE_COLOR[bin.tone] || TONE_COLOR.neutral;
      track.appendChild(bar);
      row.appendChild(track);

      if (showValues) {
        const v = doc.createElement("span");
        v.style.font = "600 12px/1 var(--font-b, system-ui, sans-serif)";
        v.style.fontVariantNumeric = "tabular-nums";
        v.style.minWidth = "44px";
        v.style.textAlign = "right";
        v.textContent = formatValue(bin.value, fmt);
        row.appendChild(v);
      } else {
        row.appendChild(doc.createElement("span"));
      }
      return row;
    }

    function buildVerticalChart(bins, max, showValues, fmt) {
      const chart = doc.createElement("div");
      chart.style.display = "grid";
      chart.style.gridTemplateColumns = `repeat(${bins.length}, minmax(0, 1fr))`;
      chart.style.alignItems = "end";
      chart.style.gap = "8px";
      chart.style.height = "120px";
      chart.style.padding = "4px 0 24px";
      chart.style.position = "relative";
      for (const bin of bins) {
        const col = doc.createElement("div");
        col.style.display = "grid";
        col.style.gridTemplateRows = "1fr auto";
        col.style.alignItems = "end";
        col.style.justifyItems = "center";
        col.style.gap = "4px";
        col.style.height = "100%";
        const bar = doc.createElement("div");
        const pct = max > 0 ? Math.max(0.02, Math.min(1, bin.value / max)) : 0.02;
        bar.style.width = "70%";
        bar.style.height = `${(pct * 100).toFixed(2)}%`;
        bar.style.background = TONE_COLOR[bin.tone] || TONE_COLOR.neutral;
        bar.style.borderRadius = "4px 4px 0 0";
        col.appendChild(bar);
        const label = doc.createElement("div");
        label.style.font = "500 10px/1.1 var(--font-b, system-ui, sans-serif)";
        label.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.7))";
        label.style.whiteSpace = "nowrap";
        label.style.overflow = "hidden";
        label.style.textOverflow = "ellipsis";
        label.style.maxWidth = "100%";
        label.textContent = showValues ? `${bin.label} · ${formatValue(bin.value, fmt)}` : bin.label;
        col.appendChild(label);
        chart.appendChild(col);
      }
      return chart;
    }

    function render(p) {
      const bins = normalizeBins(p?.bins);
      const orient = p?.orientation === "vertical" ? "vertical" : "horizontal";
      const showValues = p?.showValues !== false;
      const fmt = p?.valueFormat || "number";
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      if (!bins.length) {
        empty.textContent = String(p?.emptyMessage || "no bins");
        wrap.appendChild(empty);
        return;
      }
      const max = bins.reduce((m, b) => Math.max(m, b.value), 0);
      if (orient === "vertical") {
        wrap.appendChild(buildVerticalChart(bins, max, showValues, fmt));
      } else {
        for (const bin of bins) wrap.appendChild(buildHorizontalRow(bin, max, showValues, fmt));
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
