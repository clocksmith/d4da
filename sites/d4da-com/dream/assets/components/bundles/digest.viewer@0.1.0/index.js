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
    root.appendChild(el("div", "ui-note", "Digest viewer"));
    const list = el("div", "ui-list", "");
    root.appendChild(list);

    return {
      async update({ inputs }) {
        clearEl(list);
        const digest = inputs?.digest && typeof inputs.digest === "object" ? inputs.digest : null;
        if (!digest) {
          list.appendChild(el("div", "ui-row-title", "(no digest input)"));
          return;
        }
        const topics = Array.isArray(digest.topics) ? digest.topics : [];
        if (topics.length) {
          list.appendChild(el("div", "ui-row-meta", `topics: ${topics.join(", ")}`));
        }
        const items = Array.isArray(digest.items) ? digest.items : [];
        for (const it of items) {
          const row = el("div", "ui-row", "");
          row.appendChild(el("div", "ui-row-title", it?.title || it?.id || "item"));
          row.appendChild(el("div", "ui-row-meta", `score=${(it?.score != null) ? String(it.score) : "?"}`));
          list.appendChild(row);
        }
      }
    };
  }
};

export default withChoreography(bundle);
