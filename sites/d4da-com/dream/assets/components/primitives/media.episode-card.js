// media.episode-card: a single episode/article tile — thumbnail + show + title
// + duration + published date + short description + optional progress bar.
// Used by podcast, video, readlater, news (long-form). Composes
// media.thumbnail for the cover art.
//
// Param shape:
//   { title, show?: string, durationSec?, publishedAt?: string,
//     description?, src?, kind?: 'audio'|'video'|'image',
//     badge?: { text, tone? }, progress?: number (0..1),
//     onAction?: string (event id surfaced via dataset for InteractionBus) }

import thumbnail from "./media.thumbnail.js";

function fmtDuration(sec) {
  if (!Number.isFinite(Number(sec))) return null;
  const total = Math.max(0, Math.round(Number(sec)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${total}s`;
}

function fmtPublished(value) {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.valueOf())) return String(value);
  const now = Date.now();
  const diffSec = Math.max(0, (now - d.valueOf()) / 1000);
  if (diffSec < 86400) {
    const h = Math.max(1, Math.round(diffSec / 3600));
    return `${h}h ago`;
  }
  if (diffSec < 86400 * 7) {
    const days = Math.round(diffSec / 86400);
    return `${days}d ago`;
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function clamp01(n) {
  if (!Number.isFinite(Number(n))) return 0;
  return Math.max(0, Math.min(1, Number(n)));
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const card = doc.createElement("article");
    card.className = "prim-episode-card";
    card.style.display = "grid";
    card.style.gridTemplateColumns = "120px 1fr";
    card.style.gap = "12px";
    card.style.padding = "12px";
    card.style.borderRadius = "10px";
    card.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    card.style.background = "var(--bg-card, rgba(20, 28, 44, 0.45))";
    card.style.color = "var(--fg, #e9eef7)";

    const thumbHost = doc.createElement("div");
    thumbHost.style.minWidth = "0";
    card.appendChild(thumbHost);
    const thumbHandle = thumbnail.mount(thumbHost, {
      kind: params?.kind || "video",
      alt: params?.title ? `cover for ${params.title}` : "episode cover",
      aspectRatio: 1 // square cover by default; bundles can override via update
    });

    const body = doc.createElement("div");
    body.style.display = "grid";
    body.style.gap = "4px";
    body.style.alignContent = "start";
    body.style.minWidth = "0";
    card.appendChild(body);

    const showEl = doc.createElement("div");
    showEl.style.font = "500 11px/1 var(--font-b, system-ui, sans-serif)";
    showEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    showEl.style.textTransform = "uppercase";
    showEl.style.letterSpacing = "0.06em";
    body.appendChild(showEl);

    const titleEl = doc.createElement("h3");
    titleEl.style.margin = "0";
    titleEl.style.font = "600 15px/1.25 var(--font-a, system-ui, sans-serif)";
    titleEl.style.overflow = "hidden";
    titleEl.style.textOverflow = "ellipsis";
    titleEl.style.display = "-webkit-box";
    titleEl.style.webkitLineClamp = "2";
    titleEl.style.webkitBoxOrient = "vertical";
    body.appendChild(titleEl);

    const metaRow = doc.createElement("div");
    metaRow.style.display = "flex";
    metaRow.style.gap = "10px";
    metaRow.style.alignItems = "center";
    metaRow.style.font = "500 11px/1 var(--font-b, system-ui, sans-serif)";
    metaRow.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.66))";
    body.appendChild(metaRow);

    const durEl = doc.createElement("span");
    durEl.style.fontVariantNumeric = "tabular-nums";
    metaRow.appendChild(durEl);

    const dotEl = doc.createElement("span");
    dotEl.textContent = "·";
    dotEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.4))";
    metaRow.appendChild(dotEl);

    const pubEl = doc.createElement("span");
    metaRow.appendChild(pubEl);

    const descEl = doc.createElement("p");
    descEl.style.margin = "2px 0 0";
    descEl.style.font = "400 12px/1.45 var(--font-b, system-ui, sans-serif)";
    descEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.78))";
    descEl.style.overflow = "hidden";
    descEl.style.textOverflow = "ellipsis";
    descEl.style.display = "-webkit-box";
    descEl.style.webkitLineClamp = "2";
    descEl.style.webkitBoxOrient = "vertical";
    body.appendChild(descEl);

    const progressTrack = doc.createElement("div");
    progressTrack.style.position = "relative";
    progressTrack.style.height = "4px";
    progressTrack.style.borderRadius = "999px";
    progressTrack.style.background = "rgba(140, 168, 228, 0.14)";
    progressTrack.style.marginTop = "6px";
    const progressFill = doc.createElement("div");
    progressFill.style.position = "absolute";
    progressFill.style.inset = "0";
    progressFill.style.borderRadius = "999px";
    progressFill.style.background = "var(--accent, #8aa6e0)";
    progressTrack.appendChild(progressFill);
    body.appendChild(progressTrack);

    function render(p) {
      thumbHandle.update({
        kind: p?.kind || "video",
        src: p?.src,
        alt: p?.title ? `cover for ${p.title}` : "episode cover",
        durationSec: p?.durationSec,
        badge: p?.badge || null,
        aspectRatio: 1
      });

      showEl.textContent = String(p?.show || "").trim();
      showEl.hidden = !p?.show;

      const title = String(p?.title || "Untitled episode");
      titleEl.textContent = title;
      titleEl.title = title;

      const dur = fmtDuration(p?.durationSec);
      const pub = fmtPublished(p?.publishedAt);
      if (dur) {
        durEl.textContent = dur;
        durEl.hidden = false;
      } else durEl.hidden = true;
      if (pub) {
        pubEl.textContent = pub;
        pubEl.hidden = false;
      } else pubEl.hidden = true;
      dotEl.hidden = !(dur && pub);
      metaRow.hidden = !(dur || pub);

      if (p?.description) {
        descEl.textContent = String(p.description);
        descEl.hidden = false;
      } else descEl.hidden = true;

      const progress = p?.progress;
      if (Number.isFinite(Number(progress))) {
        const pct = clamp01(progress);
        progressFill.style.width = `${(pct * 100).toFixed(2)}%`;
        progressTrack.hidden = false;
      } else progressTrack.hidden = true;

      if (p?.onAction) {
        card.dataset.actionId = String(p.onAction);
        card.style.cursor = "pointer";
      } else {
        delete card.dataset.actionId;
        card.style.cursor = "default";
      }
    }

    render(params || {});
    root.appendChild(card);

    return {
      update(next) { render(next || {}); },
      destroy() { thumbHandle.destroy(); card.remove(); }
    };
  }
};
