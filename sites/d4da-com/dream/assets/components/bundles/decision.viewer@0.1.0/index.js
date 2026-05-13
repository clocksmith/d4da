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
    root.appendChild(el("div", "ui-note", "Decision viewer"));
    const list = el("div", "ui-list", "");
    root.appendChild(list);

    return {
      async update({ inputs }) {
        clearEl(list);
        const ledger = inputs?.decisions && typeof inputs.decisions === "object" ? inputs.decisions : null;
        const items = Array.isArray(ledger?.items) ? ledger.items : [];
        if (!items.length) {
          list.appendChild(el("div", "ui-row-title", "(no decisions input)"));
          return;
        }
        for (const it of items) {
          const row = el("div", "ui-row", "");
          row.appendChild(el("div", "ui-row-title", it?.text || it?.id || "decision"));
          row.appendChild(el("div", "ui-row-meta", it?.id || ""));
          list.appendChild(row);
        }
      }
    };
  }
};

export default withChoreography(bundle);
