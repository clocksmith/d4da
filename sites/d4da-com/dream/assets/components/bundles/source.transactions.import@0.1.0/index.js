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
  async deriveOutputs({ node, inputs }) {
    const transactions = node?.params?.transactions ?? inputs?.transactions ?? [];
    return { transactions: Array.isArray(transactions) ? transactions : [] };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Transactions import"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);
    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const outcomes = Object.fromEntries(reqs.map((r) => [
          r?.effectId || "(missing)",
          r?.effectId ? (ctx?.outcomesByEffectId?.get?.(r.effectId)?.outcome ?? null) : null
        ]));
        pre.textContent = pretty({ inputs, outputs, effectRequests: reqs, outcomes });
      }
    };
  }
};

export default withChoreography(bundle);
