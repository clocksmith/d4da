// media.thumbnail: a media tile with an image (or placeholder), aspect ratio,
// optional play indicator, optional duration overlay, optional badge, optional
// caption. Used by video, podcast (cover art), stories, captions (frame
// stills). Self-contained — uses a CSS background image rather than img tag
// so missing src renders a clean placeholder rather than a broken-image icon.
//
// Param shape:
//   { src?, alt: string, kind?: 'image'|'video'|'audio'|'unknown',
//     aspectRatio?: number,    // default 16/9
//     durationSec?, badge?: { text, tone?: 'up'|'down'|'neutral'|'highlight' },
//     caption? }

const KIND_PLACEHOLDER = {
  image: "image",
  video: "▷",
  audio: "♪",
  unknown: "?"
};

const BADGE_TONE = {
  up: { color: "var(--ok, #54c77c)", bg: "rgba(56, 199, 124, 0.85)" },
  down: { color: "#fff", bg: "rgba(232, 88, 80, 0.9)" },
  neutral: { color: "#fff", bg: "rgba(20, 28, 44, 0.85)" },
  highlight: { color: "#0E1626", bg: "rgba(244, 200, 110, 0.95)" }
};

function fmtDuration(sec) {
  if (!Number.isFinite(Number(sec))) return null;
  const s = Math.max(0, Math.round(Number(sec)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("figure");
    wrap.className = "prim-thumbnail";
    wrap.style.margin = "0";
    wrap.style.display = "grid";
    wrap.style.gap = "6px";

    const tile = doc.createElement("div");
    tile.className = "prim-thumbnail__tile";
    tile.style.position = "relative";
    tile.style.borderRadius = "8px";
    tile.style.overflow = "hidden";
    tile.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.55))";
    tile.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    tile.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.5))";
    tile.style.font = "600 12px/1.2 var(--font-b, system-ui, sans-serif)";

    const placeholder = doc.createElement("div");
    placeholder.style.position = "absolute";
    placeholder.style.inset = "0";
    placeholder.style.display = "flex";
    placeholder.style.alignItems = "center";
    placeholder.style.justifyContent = "center";
    placeholder.style.fontSize = "20px";
    placeholder.style.opacity = "0.5";
    tile.appendChild(placeholder);

    const playOverlay = doc.createElement("div");
    playOverlay.style.position = "absolute";
    playOverlay.style.left = "50%";
    playOverlay.style.top = "50%";
    playOverlay.style.transform = "translate(-50%, -50%)";
    playOverlay.style.width = "44px";
    playOverlay.style.height = "44px";
    playOverlay.style.borderRadius = "50%";
    playOverlay.style.background = "rgba(20, 28, 44, 0.62)";
    playOverlay.style.color = "#fff";
    playOverlay.style.display = "flex";
    playOverlay.style.alignItems = "center";
    playOverlay.style.justifyContent = "center";
    playOverlay.style.fontSize = "18px";
    playOverlay.style.fontWeight = "700";
    playOverlay.style.pointerEvents = "none";
    tile.appendChild(playOverlay);

    const durEl = doc.createElement("span");
    durEl.style.position = "absolute";
    durEl.style.right = "6px";
    durEl.style.bottom = "6px";
    durEl.style.font = "600 11px/1 var(--font-b, system-ui, sans-serif)";
    durEl.style.fontVariantNumeric = "tabular-nums";
    durEl.style.color = "#fff";
    durEl.style.background = "rgba(20, 28, 44, 0.78)";
    durEl.style.padding = "2px 6px";
    durEl.style.borderRadius = "3px";
    tile.appendChild(durEl);

    const badgeEl = doc.createElement("span");
    badgeEl.style.position = "absolute";
    badgeEl.style.left = "6px";
    badgeEl.style.top = "6px";
    badgeEl.style.font = "700 10px/1 var(--font-b, system-ui, sans-serif)";
    badgeEl.style.padding = "3px 7px";
    badgeEl.style.borderRadius = "999px";
    badgeEl.style.textTransform = "uppercase";
    badgeEl.style.letterSpacing = "0.06em";
    tile.appendChild(badgeEl);

    const captionEl = doc.createElement("figcaption");
    captionEl.className = "prim-thumbnail__caption";
    captionEl.style.font = "500 12px/1.3 var(--font-a, system-ui, sans-serif)";
    captionEl.style.color = "var(--fg, #e9eef7)";
    captionEl.style.whiteSpace = "nowrap";
    captionEl.style.overflow = "hidden";
    captionEl.style.textOverflow = "ellipsis";

    wrap.appendChild(tile);
    wrap.appendChild(captionEl);

    function render(p) {
      const aspect = Number.isFinite(Number(p?.aspectRatio)) ? Number(p.aspectRatio) : 16 / 9;
      tile.style.aspectRatio = `${aspect}`;
      const kind = KIND_PLACEHOLDER[p?.kind] ? p.kind : "image";
      const src = String(p?.src || "").trim();
      const alt = String(p?.alt || "media thumbnail");
      tile.setAttribute("aria-label", alt);

      if (src) {
        tile.style.backgroundImage = `url("${src.replace(/"/g, '\\"')}")`;
        tile.style.backgroundSize = "cover";
        tile.style.backgroundPosition = "center";
        placeholder.hidden = true;
      } else {
        tile.style.backgroundImage = "";
        placeholder.textContent = KIND_PLACEHOLDER[kind] || "?";
        placeholder.hidden = false;
      }

      // Play overlay only for video/audio kinds.
      if (kind === "video" || kind === "audio") {
        playOverlay.hidden = false;
        playOverlay.textContent = kind === "audio" ? "♪" : "▷";
      } else {
        playOverlay.hidden = true;
      }

      const dur = fmtDuration(p?.durationSec);
      if (dur) {
        durEl.textContent = dur;
        durEl.hidden = false;
      } else {
        durEl.hidden = true;
      }

      const badge = p?.badge;
      if (badge && badge.text) {
        const tone = BADGE_TONE[badge.tone] || BADGE_TONE.neutral;
        badgeEl.textContent = String(badge.text);
        badgeEl.style.color = tone.color;
        badgeEl.style.background = tone.bg;
        badgeEl.hidden = false;
      } else {
        badgeEl.hidden = true;
      }

      if (p?.caption) {
        captionEl.textContent = String(p.caption);
        captionEl.title = String(p.caption);
        captionEl.hidden = false;
      } else {
        captionEl.hidden = true;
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
