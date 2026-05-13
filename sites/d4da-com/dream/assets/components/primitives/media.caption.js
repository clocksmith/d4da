// media.caption: a captioning block — speaker label + timestamp + caption
// text. Different from Layer 1 text.caption (generic small text). Used for
// video/podcast transcripts, live captions, translations.
//
// Param shape:
//   { speaker?, text, startMs?, endMs?, kind?: 'spoken'|'translated'|'system',
//     confidence?: number (0..1), language?: string }

const KIND_BADGE = {
  spoken:     { label: null,         color: "var(--accent, #8aa6e0)" },
  translated: { label: "translated", color: "var(--ok, #54c77c)" },
  system:     { label: "system",     color: "var(--warn, #f4c86e)" }
};

function fmtTime(ms) {
  if (!Number.isFinite(Number(ms))) return null;
  const total = Math.max(0, Math.floor(Number(ms) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtRange(startMs, endMs) {
  const a = fmtTime(startMs);
  const b = fmtTime(endMs);
  if (a && b) return `${a} – ${b}`;
  if (a) return a;
  return null;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const block = doc.createElement("article");
    block.className = "prim-caption";
    block.style.display = "grid";
    block.style.gridTemplateColumns = "auto 1fr";
    block.style.gap = "10px";
    block.style.padding = "8px 10px";
    block.style.borderRadius = "6px";
    block.style.borderLeft = "3px solid var(--accent, #8aa6e0)";
    block.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.32))";
    block.style.color = "var(--fg, #e9eef7)";

    const meta = doc.createElement("div");
    meta.style.display = "grid";
    meta.style.gap = "2px";
    meta.style.minWidth = "60px";
    block.appendChild(meta);

    const speakerEl = doc.createElement("span");
    speakerEl.style.font = "600 11px/1.2 var(--font-a, system-ui, sans-serif)";
    speakerEl.style.letterSpacing = "0.02em";
    meta.appendChild(speakerEl);

    const timeEl = doc.createElement("span");
    timeEl.style.font = "500 10px/1 var(--font-b, system-ui, sans-serif)";
    timeEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.6))";
    timeEl.style.fontVariantNumeric = "tabular-nums";
    meta.appendChild(timeEl);

    const kindBadge = doc.createElement("span");
    kindBadge.style.display = "inline-block";
    kindBadge.style.font = "600 9px/1 var(--font-b, system-ui, sans-serif)";
    kindBadge.style.padding = "2px 6px";
    kindBadge.style.borderRadius = "999px";
    kindBadge.style.textTransform = "uppercase";
    kindBadge.style.letterSpacing = "0.06em";
    kindBadge.style.background = "rgba(140, 168, 228, 0.16)";
    kindBadge.style.alignSelf = "start";
    kindBadge.style.marginTop = "2px";
    meta.appendChild(kindBadge);

    const body = doc.createElement("div");
    body.style.display = "grid";
    body.style.gap = "4px";
    body.style.minWidth = "0";
    block.appendChild(body);

    const textEl = doc.createElement("p");
    textEl.style.margin = "0";
    textEl.style.font = "400 14px/1.5 var(--font-a, system-ui, sans-serif)";
    body.appendChild(textEl);

    const langEl = doc.createElement("span");
    langEl.style.font = "500 10px/1 var(--font-b, system-ui, sans-serif)";
    langEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    langEl.style.textTransform = "uppercase";
    langEl.style.letterSpacing = "0.06em";
    body.appendChild(langEl);

    function render(p) {
      const text = String(p?.text || "").trim();
      const kind = KIND_BADGE[p?.kind] ? p.kind : "spoken";
      const accent = KIND_BADGE[kind].color;
      block.style.borderLeftColor = accent;

      speakerEl.textContent = String(p?.speaker || "—");
      speakerEl.style.color = accent;

      const range = fmtRange(p?.startMs, p?.endMs);
      timeEl.textContent = range || "";
      timeEl.hidden = !range;

      const badgeLabel = KIND_BADGE[kind].label;
      if (badgeLabel) {
        kindBadge.textContent = badgeLabel;
        kindBadge.style.color = accent;
        kindBadge.hidden = false;
      } else {
        kindBadge.hidden = true;
      }

      if (text) {
        textEl.textContent = text;
        textEl.style.opacity = "1";
        textEl.style.fontStyle = "normal";
      } else {
        textEl.textContent = "(no caption text)";
        textEl.style.opacity = "0.5";
        textEl.style.fontStyle = "italic";
      }

      const conf = Number(p?.confidence);
      const lang = p?.language ? String(p.language) : "";
      const parts = [];
      if (lang) parts.push(lang);
      if (Number.isFinite(conf)) parts.push(`conf ${(conf * (conf <= 1 ? 100 : 1)).toFixed(0)}%`);
      langEl.textContent = parts.join(" · ");
      langEl.hidden = !parts.length;
    }

    render(params || {});
    root.appendChild(block);

    return {
      update(next) { render(next || {}); },
      destroy() { block.remove(); }
    };
  }
};
