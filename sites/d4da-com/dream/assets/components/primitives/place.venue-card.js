// place.venue-card: a venue tile with name, optional category/cuisine,
// rating, distance, address, optional thumbnail, optional badge. Used by
// friday (restaurant/movie/map), takeout, parking, travel, travelops.
// Composes media.thumbnail for the cover.
//
// Param shape:
//   { name, category?, address?, rating?: number, ratingMax?: number,
//     priceLevel?: 1|2|3|4, distanceMeters?, etaMin?, src?,
//     badge?: { text, tone? }, openState?: 'open'|'closed'|'unknown',
//     onAction?: string }

import thumbnail from "./media.thumbnail.js";

const PRICE_GLYPHS = ["", "$", "$$", "$$$", "$$$$"];

const OPEN_STATE = {
  open:    { color: "var(--ok, #54c77c)",        bg: "rgba(56, 199, 124, 0.16)", text: "open" },
  closed:  { color: "var(--err, #ef6a6a)",       bg: "rgba(232, 88, 80, 0.16)",  text: "closed" },
  unknown: { color: "var(--fg-muted, rgba(233, 238, 247, 0.6))", bg: "rgba(140, 168, 228, 0.14)", text: "hours unknown" }
};

function fmtDistance(meters) {
  if (!Number.isFinite(Number(meters))) return null;
  const m = Number(meters);
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

function fmtEta(min) {
  if (!Number.isFinite(Number(min))) return null;
  const m = Math.max(0, Math.round(Number(min)));
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
}

function fmtRating(value, max) {
  if (!Number.isFinite(Number(value))) return null;
  const m = Number.isFinite(Number(max)) ? Number(max) : 5;
  return `${Number(value).toFixed(1)}/${m}`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const card = doc.createElement("article");
    card.className = "prim-venue-card";
    card.style.display = "grid";
    card.style.gridTemplateColumns = "100px 1fr";
    card.style.gap = "12px";
    card.style.padding = "10px";
    card.style.borderRadius = "10px";
    card.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    card.style.background = "var(--bg-card, rgba(20, 28, 44, 0.45))";
    card.style.color = "var(--fg, #e9eef7)";

    const thumbHost = doc.createElement("div");
    thumbHost.style.minWidth = "0";
    card.appendChild(thumbHost);
    const thumbHandle = thumbnail.mount(thumbHost, {
      kind: "image",
      alt: params?.name ? `${params.name} photo` : "venue photo",
      aspectRatio: 1
    });

    const body = doc.createElement("div");
    body.style.display = "grid";
    body.style.gap = "4px";
    body.style.alignContent = "start";
    body.style.minWidth = "0";
    card.appendChild(body);

    const nameRow = doc.createElement("div");
    nameRow.style.display = "flex";
    nameRow.style.alignItems = "baseline";
    nameRow.style.gap = "8px";
    body.appendChild(nameRow);

    const nameEl = doc.createElement("h3");
    nameEl.style.margin = "0";
    nameEl.style.font = "600 15px/1.2 var(--font-a, system-ui, sans-serif)";
    nameEl.style.whiteSpace = "nowrap";
    nameEl.style.overflow = "hidden";
    nameEl.style.textOverflow = "ellipsis";
    nameEl.style.flex = "1";
    nameEl.style.minWidth = "0";
    nameRow.appendChild(nameEl);

    const priceEl = doc.createElement("span");
    priceEl.style.font = "600 12px/1 var(--font-b, system-ui, sans-serif)";
    priceEl.style.color = "var(--ok, #54c77c)";
    priceEl.style.flexShrink = "0";
    nameRow.appendChild(priceEl);

    const metaRow = doc.createElement("div");
    metaRow.style.display = "flex";
    metaRow.style.flexWrap = "wrap";
    metaRow.style.gap = "8px";
    metaRow.style.alignItems = "center";
    metaRow.style.font = "500 11px/1.2 var(--font-b, system-ui, sans-serif)";
    metaRow.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.66))";
    body.appendChild(metaRow);

    const categoryEl = doc.createElement("span");
    metaRow.appendChild(categoryEl);

    const ratingEl = doc.createElement("span");
    ratingEl.style.color = "var(--warn, #f4c86e)";
    ratingEl.style.fontWeight = "600";
    metaRow.appendChild(ratingEl);

    const distanceEl = doc.createElement("span");
    distanceEl.style.fontVariantNumeric = "tabular-nums";
    metaRow.appendChild(distanceEl);

    const addressEl = doc.createElement("div");
    addressEl.style.font = "400 11px/1.4 var(--font-b, system-ui, sans-serif)";
    addressEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    addressEl.style.whiteSpace = "nowrap";
    addressEl.style.overflow = "hidden";
    addressEl.style.textOverflow = "ellipsis";
    body.appendChild(addressEl);

    const stateRow = doc.createElement("div");
    stateRow.style.display = "flex";
    stateRow.style.gap = "8px";
    stateRow.style.alignItems = "center";
    stateRow.style.marginTop = "2px";
    body.appendChild(stateRow);

    const openPill = doc.createElement("span");
    openPill.style.font = "600 10px/1 var(--font-b, system-ui, sans-serif)";
    openPill.style.padding = "3px 8px";
    openPill.style.borderRadius = "999px";
    openPill.style.textTransform = "uppercase";
    openPill.style.letterSpacing = "0.06em";
    stateRow.appendChild(openPill);

    const badgeEl = doc.createElement("span");
    badgeEl.style.font = "600 10px/1 var(--font-b, system-ui, sans-serif)";
    badgeEl.style.padding = "3px 8px";
    badgeEl.style.borderRadius = "999px";
    badgeEl.style.textTransform = "uppercase";
    badgeEl.style.letterSpacing = "0.06em";
    stateRow.appendChild(badgeEl);

    function setText(el, text, hidden = !text) {
      if (hidden) {
        el.hidden = true;
      } else {
        el.textContent = text;
        el.hidden = false;
      }
    }

    function render(p) {
      thumbHandle.update({
        kind: "image",
        src: p?.src,
        alt: p?.name ? `${p.name} photo` : "venue photo",
        aspectRatio: 1,
        badge: p?.badge || null
      });

      const name = String(p?.name || "Untitled venue");
      nameEl.textContent = name;
      nameEl.title = name;

      const priceLevel = Number(p?.priceLevel);
      if (Number.isFinite(priceLevel) && PRICE_GLYPHS[priceLevel]) {
        priceEl.textContent = PRICE_GLYPHS[priceLevel];
        priceEl.hidden = false;
      } else priceEl.hidden = true;

      setText(categoryEl, p?.category || "");
      setText(ratingEl, fmtRating(p?.rating, p?.ratingMax) || "");

      const distParts = [];
      const dist = fmtDistance(p?.distanceMeters);
      const eta = fmtEta(p?.etaMin);
      if (dist) distParts.push(dist);
      if (eta) distParts.push(eta);
      setText(distanceEl, distParts.join(" · "));

      setText(addressEl, p?.address || "");

      const openKind = OPEN_STATE[p?.openState] ? p.openState : null;
      if (openKind) {
        openPill.textContent = OPEN_STATE[openKind].text;
        openPill.style.color = OPEN_STATE[openKind].color;
        openPill.style.background = OPEN_STATE[openKind].bg;
        openPill.hidden = false;
      } else openPill.hidden = true;

      // Badge in bottom row only if badge text exists AND no thumbnail badge.
      // (When thumbnail badge is set we don't want to repeat it here.)
      badgeEl.hidden = true;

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
