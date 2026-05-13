// data.ranked-list: ordered list of items, each with a rank number, primary
// label, optional secondary text, optional inline score pill, optional click
// affordance. The canonical "top N results" surface — used by news, decision,
// feed, personalfeed, readlater, datastory findings.
//
// Param shape:
//   { items: [{ id?, label, hint?, score?, scoreKind?: 'percent'|'score'|'rank',
//               tone?: 'up'|'down'|'neutral', actionLabel? }],
//     showScore?: boolean (default true),
//     emptyMessage?: string }

const SCORE_TONE = {
  up: "var(--ok, #54c77c)",
  down: "var(--err, #ef6a6a)",
  neutral: "var(--accent, #8aa6e0)"
};

function formatScore(value, kind) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (kind === "percent") return `${(n * (n <= 1 ? 100 : 1)).toFixed(1)}%`;
  if (kind === "rank") return `#${Math.round(n)}`;
  return n >= 100 ? Math.round(n).toString() : n.toFixed(2);
}

function deriveTone(it) {
  if (it?.tone === "up" || it?.tone === "down" || it?.tone === "neutral") return it.tone;
  const n = Number(it?.score);
  if (!Number.isFinite(n)) return "neutral";
  if (n > 0.6) return "up";
  if (n < 0.3) return "down";
  return "neutral";
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("ol");
    wrap.className = "prim-ranked-list";
    wrap.style.listStyle = "none";
    wrap.style.margin = "0";
    wrap.style.padding = "0";
    wrap.style.display = "grid";
    wrap.style.gap = "4px";
    wrap.style.color = "var(--fg, #e9eef7)";

    const empty = doc.createElement("div");
    empty.className = "prim-ranked-list__empty";
    empty.style.padding = "10px 12px";
    empty.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    empty.style.fontStyle = "italic";
    empty.style.fontSize = "13px";

    function makeRow(index, item, showScore) {
      const li = doc.createElement("li");
      li.className = "prim-ranked-list__row";
      li.style.display = "grid";
      li.style.gridTemplateColumns = "auto 1fr auto";
      li.style.alignItems = "center";
      li.style.gap = "10px";
      li.style.padding = "8px 10px";
      li.style.borderRadius = "8px";
      li.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.32))";
      li.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.12))";

      const rankEl = doc.createElement("span");
      rankEl.className = "prim-ranked-list__rank";
      rankEl.style.font = "600 11px/1 var(--font-b, system-ui, sans-serif)";
      rankEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.6))";
      rankEl.style.minWidth = "20px";
      rankEl.style.textAlign = "right";
      rankEl.textContent = String(index + 1).padStart(2, "0");
      li.appendChild(rankEl);

      const body = doc.createElement("div");
      body.style.minWidth = "0";
      const label = doc.createElement("div");
      label.className = "prim-ranked-list__label";
      label.style.font = "500 13px/1.3 var(--font-a, system-ui, sans-serif)";
      label.style.whiteSpace = "nowrap";
      label.style.overflow = "hidden";
      label.style.textOverflow = "ellipsis";
      label.textContent = String(item?.label ?? item?.title ?? item?.id ?? "(item)");
      body.appendChild(label);
      if (item?.hint) {
        const hint = doc.createElement("div");
        hint.className = "prim-ranked-list__hint";
        hint.style.font = "400 11px/1.3 var(--font-b, system-ui, sans-serif)";
        hint.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
        hint.style.whiteSpace = "nowrap";
        hint.style.overflow = "hidden";
        hint.style.textOverflow = "ellipsis";
        hint.textContent = String(item.hint);
        body.appendChild(hint);
      }
      li.appendChild(body);

      const right = doc.createElement("div");
      right.style.display = "flex";
      right.style.alignItems = "center";
      right.style.gap = "8px";

      if (showScore) {
        const score = formatScore(item?.score, item?.scoreKind);
        if (score != null) {
          const pill = doc.createElement("span");
          pill.className = "prim-ranked-list__score";
          pill.style.font = "600 11px/1 var(--font-b, system-ui, sans-serif)";
          pill.style.fontVariantNumeric = "tabular-nums";
          pill.style.padding = "3px 8px";
          pill.style.borderRadius = "999px";
          pill.style.color = SCORE_TONE[deriveTone(item)];
          pill.style.background = "rgba(140, 168, 228, 0.16)";
          pill.textContent = score;
          right.appendChild(pill);
        }
      }
      if (item?.actionLabel) {
        const action = doc.createElement("button");
        action.type = "button";
        action.className = "prim-ranked-list__action";
        action.style.font = "500 12px/1 var(--font-b, system-ui, sans-serif)";
        action.style.padding = "4px 10px";
        action.style.borderRadius = "6px";
        action.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
        action.style.background = "transparent";
        action.style.color = "var(--fg, #e9eef7)";
        action.style.cursor = "pointer";
        action.textContent = String(item.actionLabel);
        right.appendChild(action);
      }
      li.appendChild(right);
      return li;
    }

    function render(p) {
      const items = Array.isArray(p?.items) ? p.items : [];
      const showScore = p?.showScore !== false;
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      if (!items.length) {
        empty.textContent = String(p?.emptyMessage || "no ranked items");
        wrap.appendChild(empty);
        return;
      }
      for (let i = 0; i < items.length; i++) {
        wrap.appendChild(makeRow(i, items[i], showScore));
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
