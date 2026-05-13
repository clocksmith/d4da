// data.diff: side-by-side before/after with a computed delta. Surfaces a
// single quantitative change. Used by datastory, portfolio (rebalance vs
// current), expense (this period vs last), workops (estimate vs actual).
//
// Param shape:
//   { before, after, label?, format?: 'number' | 'currency' | 'percent' | 'duration',
//     currency?: string, deltaUnits?: 'absolute' | 'percent' | 'both' }

const TONE = {
  up: "var(--ok, #54c77c)",
  down: "var(--err, #ef6a6a)",
  neutral: "var(--fg-muted, rgba(233, 238, 247, 0.62))"
};

function formatNumber(v, fmt, currency) {
  if (v == null || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (fmt === "currency") {
    const symbol = currency ? `${currency} ` : "$";
    const abs = Math.abs(n);
    const formatted = abs >= 1000
      ? n.toLocaleString(undefined, { maximumFractionDigits: 0 })
      : n.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: abs >= 1 ? 2 : 0 });
    return `${symbol}${formatted}`;
  }
  if (fmt === "percent") return `${(n * 100).toFixed(1)}%`;
  if (fmt === "duration") {
    const abs = Math.abs(n);
    if (abs >= 3600) return `${(abs / 3600).toFixed(1)}h`;
    if (abs >= 60) return `${(abs / 60).toFixed(1)}m`;
    return `${abs}s`;
  }
  return n.toLocaleString();
}

function deltaSummary(before, after, fmt, currency, deltaUnits) {
  const a = Number(before);
  const b = Number(after);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { absolute: null, percent: null, tone: "neutral" };
  const diff = b - a;
  const tone = diff > 0 ? "up" : (diff < 0 ? "down" : "neutral");
  const absolute = formatNumber(diff, fmt, currency);
  const sign = diff > 0 ? "+" : (diff < 0 ? "−" : "±");
  const pct = a !== 0 ? ((diff / Math.abs(a)) * 100) : null;
  const percent = pct == null ? null : `${diff >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
  // Strip the formatNumber sign because we render our own.
  const absoluteSigned = absolute.startsWith("-") || absolute.startsWith("−")
    ? absolute
    : (diff < 0 ? `−${absolute}` : `${sign}${absolute}`);
  return { absolute: absoluteSigned, percent, tone };
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const card = doc.createElement("section");
    card.className = "prim-diff";
    card.style.display = "grid";
    card.style.gridTemplateColumns = "1fr auto 1fr";
    card.style.alignItems = "center";
    card.style.gap = "12px";
    card.style.padding = "12px 14px";
    card.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    card.style.borderRadius = "10px";
    card.style.background = "var(--bg-card, rgba(20, 28, 44, 0.45))";
    card.style.color = "var(--fg, #e9eef7)";

    function makeSide(side) {
      const col = doc.createElement("div");
      col.style.display = "grid";
      col.style.gap = "4px";
      col.style.justifyItems = side === "before" ? "start" : "end";
      const cap = doc.createElement("div");
      cap.style.font = "500 11px/1.2 var(--font-b, system-ui, sans-serif)";
      cap.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
      cap.style.letterSpacing = "0.06em";
      cap.style.textTransform = "uppercase";
      const val = doc.createElement("div");
      val.style.font = "600 22px/1 var(--font-a, system-ui, sans-serif)";
      val.style.fontVariantNumeric = "tabular-nums";
      col.appendChild(cap);
      col.appendChild(val);
      return { col, cap, val };
    }
    const before = makeSide("before");
    const after = makeSide("after");

    const arrowCol = doc.createElement("div");
    arrowCol.style.display = "grid";
    arrowCol.style.gap = "2px";
    arrowCol.style.justifyItems = "center";
    const arrow = doc.createElement("div");
    arrow.style.font = "600 16px/1 var(--font-a, system-ui, sans-serif)";
    arrow.textContent = "→";
    const deltaPill = doc.createElement("div");
    deltaPill.style.font = "600 12px/1 var(--font-b, system-ui, sans-serif)";
    deltaPill.style.padding = "2px 8px";
    deltaPill.style.borderRadius = "999px";
    deltaPill.style.background = "rgba(140, 168, 228, 0.16)";
    arrowCol.appendChild(arrow);
    arrowCol.appendChild(deltaPill);

    card.appendChild(before.col);
    card.appendChild(arrowCol);
    card.appendChild(after.col);

    function render(p) {
      const fmt = p?.format || "number";
      const currency = p?.currency || null;
      before.cap.textContent = String(p?.beforeLabel || p?.label || "Before");
      after.cap.textContent = String(p?.afterLabel || (p?.label ? p.label : "After"));
      before.val.textContent = formatNumber(p?.before, fmt, currency);
      after.val.textContent = formatNumber(p?.after, fmt, currency);
      const summary = deltaSummary(p?.before, p?.after, fmt, currency, p?.deltaUnits);
      const units = p?.deltaUnits || "both";
      const parts = [];
      if (summary.absolute && (units === "absolute" || units === "both")) parts.push(summary.absolute);
      if (summary.percent && (units === "percent" || units === "both")) parts.push(`(${summary.percent})`);
      deltaPill.textContent = parts.length ? parts.join(" ") : "—";
      deltaPill.style.color = TONE[summary.tone] || TONE.neutral;
      arrow.style.color = TONE[summary.tone] || TONE.neutral;
    }

    render(params || {});
    root.appendChild(card);

    return {
      update(next) { render(next || {}); },
      destroy() { card.remove(); }
    };
  }
};
