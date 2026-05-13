// media.play-chip: inline chip with a play/pause glyph, title, and optional
// duration. Used by podcast, video, captions, stories, translation. Standalone
// primitive — does not actually drive playback; surfaces "ready to play"
// state and an action affordance the bundle can wire to InteractionBus.
//
// Param shape:
//   { title, durationSec?, isPlaying?: boolean, kind?: 'audio'|'video'|'clip',
//     subtitle?, onAction? (event id surfaced in dataset for InteractionBus) }

function fmtDuration(sec) {
  if (!Number.isFinite(Number(sec))) return null;
  const s = Math.max(0, Math.round(Number(sec)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

const KIND_GLYPH = {
  audio: "♪",
  video: "▷",
  clip: "▷"
};

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const chip = doc.createElement("button");
    chip.type = "button";
    chip.className = "prim-play-chip";
    chip.style.display = "inline-flex";
    chip.style.alignItems = "center";
    chip.style.gap = "10px";
    chip.style.padding = "6px 12px 6px 6px";
    chip.style.borderRadius = "999px";
    chip.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.45))";
    chip.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    chip.style.color = "var(--fg, #e9eef7)";
    chip.style.font = "500 13px/1.2 var(--font-a, system-ui, sans-serif)";
    chip.style.cursor = "pointer";
    chip.style.maxWidth = "100%";

    const playEl = doc.createElement("span");
    playEl.style.display = "inline-flex";
    playEl.style.alignItems = "center";
    playEl.style.justifyContent = "center";
    playEl.style.width = "26px";
    playEl.style.height = "26px";
    playEl.style.borderRadius = "50%";
    playEl.style.background = "var(--accent, #8aa6e0)";
    playEl.style.color = "#0E1626";
    playEl.style.fontSize = "12px";
    playEl.style.fontWeight = "700";
    playEl.style.flexShrink = "0";
    chip.appendChild(playEl);

    const body = doc.createElement("span");
    body.style.display = "grid";
    body.style.gridTemplateRows = "auto auto";
    body.style.gap = "1px";
    body.style.minWidth = "0";
    chip.appendChild(body);

    const titleEl = doc.createElement("span");
    titleEl.style.font = "500 13px/1.2 var(--font-a, system-ui, sans-serif)";
    titleEl.style.whiteSpace = "nowrap";
    titleEl.style.overflow = "hidden";
    titleEl.style.textOverflow = "ellipsis";
    titleEl.style.maxWidth = "240px";
    body.appendChild(titleEl);

    const subEl = doc.createElement("span");
    subEl.style.font = "400 11px/1.2 var(--font-b, system-ui, sans-serif)";
    subEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.6))";
    subEl.style.whiteSpace = "nowrap";
    subEl.style.overflow = "hidden";
    subEl.style.textOverflow = "ellipsis";
    body.appendChild(subEl);

    const durEl = doc.createElement("span");
    durEl.style.font = "500 11px/1 var(--font-b, system-ui, sans-serif)";
    durEl.style.fontVariantNumeric = "tabular-nums";
    durEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    durEl.style.flexShrink = "0";
    chip.appendChild(durEl);

    function render(p) {
      const isPlaying = !!p?.isPlaying;
      const kind = String(p?.kind || "clip");
      playEl.textContent = isPlaying ? "❚❚" : (KIND_GLYPH[kind] || "▷");
      playEl.style.background = isPlaying
        ? "var(--warn, #f4c86e)"
        : "var(--accent, #8aa6e0)";

      const title = String(p?.title || "Untitled");
      titleEl.textContent = title;
      titleEl.title = title;

      const sub = p?.subtitle ? String(p.subtitle) : "";
      subEl.textContent = sub;
      subEl.hidden = !sub;

      const dur = fmtDuration(p?.durationSec);
      if (dur) {
        durEl.textContent = dur;
        durEl.hidden = false;
      } else {
        durEl.hidden = true;
      }

      if (p?.onAction) {
        chip.dataset.actionId = String(p.onAction);
      } else {
        delete chip.dataset.actionId;
      }
      chip.setAttribute("aria-label", `${isPlaying ? "Pause" : "Play"} ${title}`);
    }

    render(params || {});
    root.appendChild(chip);

    return {
      update(next) { render(next || {}); },
      destroy() { chip.remove(); }
    };
  }
};
