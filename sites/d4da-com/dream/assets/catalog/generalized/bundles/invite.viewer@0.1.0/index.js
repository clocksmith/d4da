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
    root.appendChild(el("div", "ui-note", "Invite viewer"));
    const box = el("div", "ui-list", "");
    root.appendChild(box);

    return {
      async update({ inputs }) {
        clearEl(box);
        const exp = inputs?.export && typeof inputs.export === "object" ? inputs.export : null;
        if (!exp) {
          box.appendChild(el("div", "ui-row-title", "(no export input)"));
          return;
        }
        box.appendChild(el("div", "ui-row-meta", `mime: ${exp.mime || ""}  filename: ${exp.filename || ""}`.trim()));
        box.appendChild(el("div", "ui-row-title", `bytes: ${exp.bytes || ""}`));
        const row = el("div", "ui-row", "");
        row.appendChild(el("div", "ui-row-title", "designHash"));
        row.appendChild(el("div", "ui-row-meta", exp?.designHash?.hex ? String(exp.designHash.hex).slice(0, 12) : ""));
        box.appendChild(row);
      }
    };
  }
};

export default withChoreography(bundle);
