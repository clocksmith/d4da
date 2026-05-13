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
    root.appendChild(el("div", "ui-note", "Group plan viewer"));
    const list = el("div", "ui-list", "");
    root.appendChild(list);

    return {
      async update({ inputs }) {
        clearEl(list);
        const poll = inputs?.poll && typeof inputs.poll === "object" ? inputs.poll : null;
        const booking = inputs?.bookingDraft && typeof inputs.bookingDraft === "object" ? inputs.bookingDraft : null;

        if (poll) {
          list.appendChild(el("div", "ui-row-meta", `pollId: ${poll.pollId || ""}  deadlineHours: ${poll.deadlineHours || ""}`));
          const opts = Array.isArray(poll.options) ? poll.options : [];
          for (const o of opts) {
            const row = el("div", "ui-row", "");
            row.appendChild(el("div", "ui-row-title", `option: ${o}`));
            row.appendChild(el("div", "ui-row-meta", "vote"));
            list.appendChild(row);
          }
        }

        if (booking) {
          list.appendChild(el("div", "ui-row-meta", `booking: ${booking.status || ""}  partySize: ${booking.partySize || ""}`));
          const row = el("div", "ui-row", "");
          row.appendChild(el("div", "ui-row-title", `selected: ${booking.selectedOptionId || ""}`));
          row.appendChild(el("div", "ui-row-meta", booking.dateIso || ""));
          list.appendChild(row);
        }

        if (!poll && !booking) {
          list.appendChild(el("div", "ui-row-title", "(no inputs)"));
        }
      }
    };
  }
};

export default withChoreography(bundle);
