import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function pretty(x) {
  try { return JSON.stringify(x, null, 2); } catch { return String(x); }
}

function findPackReq(node) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === "Pack.Build" || r?.type === "Pack.Import") || null;
}

const bundle = {
  async deriveOutputs({ node }) {
    const req = findPackReq(node);
    const args = req?.args || {};
    const packId = args?.packId ?? args?.contentId ?? null;
    const manifestKey = args?.outputs?.manifest?.key ?? null;
    const exportKey = args?.outputs?.export?.key ?? null;
    return { pack: { packId, manifestKey, exportKey } };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Offline pack build/install"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);

    return {
      async update({ node, ctx, outputs }) {
        const req = findPackReq(node);
        const outcome = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId) : null;
        pre.textContent = pretty({
          effectType: req?.type ?? null,
          outputs,
          outcome
        });
      }
    };
  }
};

export default withChoreography(bundle);
