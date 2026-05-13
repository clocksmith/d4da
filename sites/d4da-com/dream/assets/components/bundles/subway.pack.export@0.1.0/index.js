import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function bytesLabel(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  if (v < 1024) return `${v} B`;
  return `${(v / 1024).toFixed(1)} KB`;
}

const bundle = {
  async deriveOutputs() {
    return {};
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Export"));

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

    const status = el("div");
    status.style.display = "grid";
    status.style.gap = "6px";
    card.appendChild(status);

    const rowTarget = el("div", "ui-row");
    rowTarget.appendChild(el("span", "ui-row-title", "Target"));
    const rowTargetMeta = el("span", "ui-row-meta", "—");
    rowTarget.appendChild(rowTargetMeta);
    status.appendChild(rowTarget);

    const rowFile = el("div", "ui-row");
    rowFile.appendChild(el("span", "ui-row-title", "Artifact"));
    const rowFileMeta = el("span", "ui-row-meta", "pending");
    rowFile.appendChild(rowFileMeta);
    status.appendChild(rowFile);

    return {
      async update({ node, ctx }) {
        const req = findEffectRequest(node, "Share.Handoff");
        const outcome = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId) : null;
        const o = outcome?.outcome || {};

        title.textContent = "Pack export";
        subtitle.textContent = o?.filename
          ? `${o.filename} (${bytesLabel(o.bytes)})`
          : "Prepare downloadable artifact";

        rowTargetMeta.textContent = String(req?.args?.target || o?.target || "download");
        rowFileMeta.textContent = outcome
          ? `${String(o?.contentId || req?.args?.contentId || "artifact")} · ${bytesLabel(o?.bytes)}`
          : "pending";
      }
    };
  }
};

export default withChoreography(bundle);
