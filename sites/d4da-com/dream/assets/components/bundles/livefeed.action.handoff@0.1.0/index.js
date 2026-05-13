import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function readActionStatus(node, ctx) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const r = reqs.find((x) => x?.type === "Notify.System" || x?.type === "Share.System") || null;
  if (!r) return { state: "neutral", text: "no action queued" };
  const out = r.effectId ? ctx?.outcomesByEffectId?.get?.(r.effectId) : null;
  if (!out) return { state: "pending", text: "dispatching" };
  if (out?.ok === false) return { state: "err", text: "dispatch failed" };
  return { state: "ok", text: "dispatched" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "action.handoff";
  panel.style.display = "flex"; panel.style.flexDirection = "column";
  panel.style.gap = tokens.space[6] + "px"; panel.style.padding = tokens.space[7] + "px";
  panel.style.borderRadius = tokens.radius.lg + "px"; panel.style.border = "1px solid " + tokens.color.borderDefault;
  panel.style.background = tokens.color.surface;
  return panel;
}

const bundle = {
  async deriveOutputs({ node, inputs }) { return { artifact: node?.params?.artifact ?? inputs?.artifact ?? null }; },
  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);
    const titleSlot = doc.createElement("div"); panel.appendChild(titleSlot);
    heading.mount(titleSlot, { level: 3, text: "Send" });
    const statusSlot = doc.createElement("div"); panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "neutral", text: "no action queued" });
    return {
      async update({ node, ctx }) { statusHandle.update(readActionStatus(node, ctx)); }
    };
  }
};

export default withChoreography(bundle);
