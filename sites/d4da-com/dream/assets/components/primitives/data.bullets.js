// data.bullets: a marker-tagged bulleted list. Each bullet has a kind that
// chooses its glyph and tone (positive/negative/neutral/insight). Used for
// dailybriefing summaries, news takeaways, datastory findings, decision
// rationale, podcast transcripts (key points).
//
// Param shape:
//   { items: [{ text: string, kind?: 'positive'|'negative'|'neutral'|'insight'|'caution', hint?: string }],
//     emptyMessage?: string }

const MARKER_FOR = {
  positive: { glyph: "+", color: "var(--ok, #54c77c)" },
  negative: { glyph: "−", color: "var(--err, #ef6a6a)" },
  caution:  { glyph: "!", color: "var(--warn, #f4c86e)" },
  insight:  { glyph: "★", color: "var(--accent, #8aa6e0)" },
  neutral:  { glyph: "•", color: "var(--fg-muted, rgba(233, 238, 247, 0.62))" }
};

function normalizeItems(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const it of raw) {
    if (it == null) continue;
    if (typeof it === "string") {
      out.push({ text: it, kind: "neutral", hint: "" });
      continue;
    }
    if (typeof it !== "object") continue;
    const text = String(it.text ?? it.label ?? "").trim();
    if (!text) continue;
    const kind = MARKER_FOR[it.kind] ? it.kind : "neutral";
    out.push({ text, kind, hint: it.hint == null ? "" : String(it.hint) });
  }
  return out;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("ul");
    wrap.className = "prim-bullets";
    wrap.style.listStyle = "none";
    wrap.style.margin = "0";
    wrap.style.padding = "0";
    wrap.style.display = "grid";
    wrap.style.gap = "6px";
    wrap.style.color = "var(--fg, #e9eef7)";

    const empty = doc.createElement("div");
    empty.className = "prim-bullets__empty";
    empty.style.padding = "6px 0";
    empty.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    empty.style.fontStyle = "italic";
    empty.style.fontSize = "13px";

    function makeRow(item) {
      const li = doc.createElement("li");
      li.className = "prim-bullets__row";
      li.style.display = "grid";
      li.style.gridTemplateColumns = "auto 1fr";
      li.style.gap = "10px";
      li.style.alignItems = "baseline";

      const marker = doc.createElement("span");
      marker.className = "prim-bullets__marker";
      const m = MARKER_FOR[item.kind] || MARKER_FOR.neutral;
      marker.textContent = m.glyph;
      marker.style.color = m.color;
      marker.style.font = "700 14px/1 var(--font-a, system-ui, sans-serif)";
      marker.style.minWidth = "12px";
      marker.style.textAlign = "center";
      li.appendChild(marker);

      const body = doc.createElement("div");
      const text = doc.createElement("span");
      text.style.font = "400 13px/1.45 var(--font-a, system-ui, sans-serif)";
      text.textContent = item.text;
      body.appendChild(text);
      if (item.hint) {
        const hint = doc.createElement("span");
        hint.style.font = "400 11px/1.4 var(--font-b, system-ui, sans-serif)";
        hint.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
        hint.style.marginLeft = "8px";
        hint.textContent = item.hint;
        body.appendChild(hint);
      }
      li.appendChild(body);
      return li;
    }

    function render(p) {
      const items = normalizeItems(p?.items);
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      if (!items.length) {
        empty.textContent = String(p?.emptyMessage || "no items");
        wrap.appendChild(empty);
        return;
      }
      for (const item of items) wrap.appendChild(makeRow(item));
    }

    render(params || {});
    root.appendChild(wrap);

    return {
      update(next) { render(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
