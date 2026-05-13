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

const bundle = {
  async deriveOutputs({ node, ctx }) {
    const req = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests.find((r) => r?.type === "Store.Read") : null;
    const outcome = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId) : null;
    return { thread: outcome?.value ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Import thread (local-only)"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);
    return {
      async update({ node, ctx }) {
        const req = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests.find((r) => r?.type === "Store.Read") : null;
        const outcome = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId) : null;
        pre.textContent = pretty({ read: req?.args ?? null, outcome });
      }
    };
  }
};

export default withChoreography(bundle);
