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
    return {
      "subscriptions": (node?.params?.subscriptions ?? inputs?.subscriptions ?? null)
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Subscription Detect"));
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
