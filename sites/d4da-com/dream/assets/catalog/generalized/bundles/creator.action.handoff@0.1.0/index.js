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

function bytesLabel(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  if (v < 1024) return `${v} B`;
  return `${(v / 1024).toFixed(1)} KB`;
}

function findRequests(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.filter((r) => r?.type === type);
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      artifact: node?.params?.artifact ?? inputs?.artifact ?? null
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Creator Action Handoff"));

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

    const rows = el("div");
    rows.style.display = "grid";
    rows.style.gap = "6px";
    card.appendChild(rows);

    return {
      async update({ node, ctx }) {
        const storeWrites = findRequests(node, "Store.Write");
        const packBuilds = findRequests(node, "Pack.Build");
        const firstPack = packBuilds[0] || null;
        const firstPackOutcome = firstPack?.effectId ? ctx?.outcomesByEffectId?.get?.(firstPack.effectId)?.outcome : null;

        title.textContent = "Handoff builder";
        subtitle.textContent = firstPackOutcome?.packId
          ? `pack ${firstPackOutcome.packId} ready`
          : "Prepare artifact handoff";

        clearEl(rows);

        const rowWrite = el("div", "ui-row");
        rowWrite.appendChild(el("span", "ui-row-title", "Store writes"));
        rowWrite.appendChild(el("span", "ui-row-meta", String(storeWrites.length)));
        rows.appendChild(rowWrite);

        const rowPack = el("div", "ui-row");
        rowPack.appendChild(el("span", "ui-row-title", "Pack build"));
        rowPack.appendChild(el("span", "ui-row-meta", firstPackOutcome ? "ok" : "pending"));
        rows.appendChild(rowPack);

        if (firstPackOutcome) {
          const rowBytes = el("div", "ui-row");
          rowBytes.appendChild(el("span", "ui-row-title", "Payload"));
          rowBytes.appendChild(el("span", "ui-row-meta", bytesLabel(firstPackOutcome.totalBytes)));
          rows.appendChild(rowBytes);
        }
      }
    };
  }
};

export default withChoreography(bundle);
