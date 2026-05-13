import { withChoreography } from "../_shared/choreography.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";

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
      "items": (node?.params?.items ?? inputs?.items ?? null)
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Physicssandbox Source Collect"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);
    const sensorPanel = attachSensorPanel(root.ownerDocument, root);

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const outcomes = Object.fromEntries(reqs.map((r) => [
          r?.effectId || "(missing)",
          r?.effectId ? (ctx?.outcomesByEffectId?.get?.(r.effectId)?.outcome ?? null) : null
        ]));
        pre.textContent = pretty({ inputs, outputs, effectRequests: reqs, outcomes });
        sensorPanel.update(node, ctx);
      }
    };
  }
};

export default withChoreography(bundle);
