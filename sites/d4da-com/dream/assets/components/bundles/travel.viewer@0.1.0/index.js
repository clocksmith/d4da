import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(e) {
  while (e.firstChild) e.removeChild(e.firstChild);
}

const bundle = {
  async deriveOutputs() {
    return { ui: null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Travel viewer"));
    const list = el("div", "ui-list", "");
    root.appendChild(list);

    return {
      async update({ inputs }) {
        clearEl(list);
        const itinerary = inputs?.itinerary && typeof inputs.itinerary === "object" ? inputs.itinerary : null;
        const booking = inputs?.bookingDraft && typeof inputs.bookingDraft === "object" ? inputs.bookingDraft : null;

        const legs = Array.isArray(itinerary?.legs) ? itinerary.legs : [];
        if (legs.length) {
          list.appendChild(el("div", "ui-row-meta", "itinerary"));
          for (const leg of legs) {
            const row = el("div", "ui-row", "");
            row.appendChild(el("div", "ui-row-title", `${leg.kind || "leg"}: ${leg.from || ""} -> ${leg.to || ""}`.trim()));
            row.appendChild(el("div", "ui-row-meta", leg.dateIso || ""));
            list.appendChild(row);
          }
        }

        if (booking) {
          list.appendChild(el("div", "ui-row-meta", "booking"));
          const row = el("div", "ui-row", "");
          row.appendChild(el("div", "ui-row-title", booking.status || "draft"));
          row.appendChild(el("div", "ui-row-meta", booking.kind || ""));
          list.appendChild(row);
        }

        if (!legs.length && !booking) {
          list.appendChild(el("div", "ui-row-title", "(no inputs)"));
        }
      }
    };
  }
};

export default withChoreography(bundle);
