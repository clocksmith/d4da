import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function parseBooking(fetchOutcomeEntry) {
  const text = String(fetchOutcomeEntry?.outcome?.text || "");
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function formatTime(iso) {
  const t = Date.parse(String(iso || ""));
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const bundle = {
  async deriveOutputs({ node }) {
    return { bookingDraft: node?.params?.bookingDraft ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Draft booking"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const title = el("div");
    title.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(title);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const holds = el("div");
    holds.style.display = "grid";
    holds.style.gap = "6px";
    card.appendChild(holds);

    const status = el("div");
    status.style.display = "grid";
    status.style.gap = "6px";
    card.appendChild(status);

    const fetchRow = el("div", "ui-row");
    const fetchTitle = el("span", "ui-row-title", "Booking fetch");
    const fetchMeta = el("span", "ui-row-meta", "pending");
    fetchRow.appendChild(fetchTitle);
    fetchRow.appendChild(fetchMeta);
    status.appendChild(fetchRow);

    const saveRow = el("div", "ui-row");
    const saveTitle = el("span", "ui-row-title", "Draft persist");
    const saveMeta = el("span", "ui-row-meta", "pending");
    saveRow.appendChild(saveTitle);
    saveRow.appendChild(saveMeta);
    status.appendChild(saveRow);

    return {
      async update({ node, ctx }) {
        const fetchReq = findEffectRequest(node, "Net.Fetch");
        const saveReq = findEffectRequest(node, "Store.Write");
        const fetchOutcome = fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null;
        const saveOutcome = saveReq?.effectId ? ctx?.outcomesByEffectId?.get?.(saveReq.effectId) : null;
        const booking = parseBooking(fetchOutcome);

        title.textContent = booking?.bookingId ? `Booking ${booking.bookingId}` : "Booking draft";
        subtitle.textContent = booking?.status
          ? `status: ${booking.status}`
          : "Awaiting booking hold details";

        clearEl(holds);
        const holdRows = Array.isArray(booking?.holds) ? booking.holds : [];
        if (!holdRows.length) {
          holds.appendChild(el("div", "ui-row-meta", "no holds yet"));
        } else {
          for (const h of holdRows) {
            const row = el("div", "ui-row");
            row.appendChild(el("span", "ui-row-title", `${h?.kind || "item"} · ${h?.id || "—"}`));
            row.appendChild(el("span", "ui-row-meta", formatTime(h?.timeIso)));
            holds.appendChild(row);
          }
        }

        fetchMeta.textContent = fetchOutcome ? "fetch: ok" : "fetch: pending";
        saveMeta.textContent = saveOutcome ? "save: ok" : "save: pending";
      }
    };
  }
};

export default withChoreography(bundle);
