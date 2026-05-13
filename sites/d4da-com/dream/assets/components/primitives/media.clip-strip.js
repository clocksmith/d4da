// media.clip-strip: horizontal strip of clip thumbnails with optional duration
// overlays and selection state. Used by video editor, podcast queues, stories
// reels, captions (frame previews). Composes media.thumbnail per cell.
//
// Param shape:
//   { clips: [{ id, title?, durationSec?, src?, kind?: 'image'|'video'|'audio',
//               badge?, selected?: boolean }],
//     activeClipId?: string,
//     emptyMessage?: string,
//     onSelect?: string (event id surfaced via dataset for InteractionBus) }

import thumbnail from "./media.thumbnail.js";

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("div");
    wrap.className = "prim-clip-strip";
    wrap.style.display = "flex";
    wrap.style.gap = "8px";
    wrap.style.overflowX = "auto";
    wrap.style.padding = "4px 2px";
    wrap.style.scrollbarWidth = "thin";

    const empty = doc.createElement("div");
    empty.style.padding = "10px 8px";
    empty.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    empty.style.fontStyle = "italic";
    empty.style.fontSize = "13px";

    const handles = [];

    function buildCell(clip, isActive, onSelectEventId) {
      const cell = doc.createElement("button");
      cell.type = "button";
      cell.className = "prim-clip-strip__cell";
      cell.style.flex = "0 0 auto";
      cell.style.width = "140px";
      cell.style.padding = "0";
      cell.style.background = "transparent";
      cell.style.border = isActive
        ? "2px solid var(--accent, #8aa6e0)"
        : "2px solid transparent";
      cell.style.borderRadius = "10px";
      cell.style.cursor = "pointer";
      cell.style.transition = "border-color 120ms ease";

      const inner = doc.createElement("div");
      inner.style.padding = "2px";
      cell.appendChild(inner);
      const handle = thumbnail.mount(inner, {
        src: clip?.src,
        alt: clip?.title ? `clip: ${clip.title}` : "clip",
        kind: clip?.kind || "video",
        durationSec: clip?.durationSec,
        badge: clip?.badge || null,
        caption: clip?.title || null,
        aspectRatio: 16 / 9
      });
      handles.push(handle);

      if (onSelectEventId) {
        cell.dataset.actionId = onSelectEventId;
        cell.dataset.clipId = String(clip?.id || "");
      }
      cell.setAttribute("aria-pressed", isActive ? "true" : "false");
      return cell;
    }

    function clear() {
      for (const h of handles) {
        try { h?.destroy?.(); } catch { /* ignore */ }
      }
      handles.length = 0;
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
    }

    function render(p) {
      clear();
      const clips = Array.isArray(p?.clips) ? p.clips : [];
      if (!clips.length) {
        empty.textContent = String(p?.emptyMessage || "no clips");
        wrap.appendChild(empty);
        return;
      }
      const activeId = String(p?.activeClipId || "");
      const onSelect = p?.onSelect || "";
      for (const clip of clips) {
        const isActive = activeId && String(clip?.id || "") === activeId;
        wrap.appendChild(buildCell(clip, !!isActive || !!clip?.selected, onSelect));
      }
    }

    render(params || {});
    root.appendChild(wrap);

    return {
      update(next) { render(next || {}); },
      destroy() { clear(); wrap.remove(); }
    };
  }
};
