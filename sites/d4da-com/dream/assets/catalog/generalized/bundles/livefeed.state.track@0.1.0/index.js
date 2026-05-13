import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function readPersistStatus(node, ctx) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const r = reqs.find((x) => x?.type === "Store.Write") || null;
  if (!r) return { state: "neutral", text: "no persist target" };
  const out = r.effectId ? ctx?.outcomesByEffectId?.get?.(r.effectId) : null;
  if (!out) return { state: "pending", text: "persisting" };
  if (out?.ok === false) return { state: "err", text: "persist failed" };
  return { state: "ok", text: "persisted" };
}

function summarizeState(state) {
  if (!state || typeof state !== "object") return [];
  return [
    { key: "unread", value: state.unread != null ? String(state.unread) : "0" },
    { key: "lastAt", value: state.lastAt ? String(state.lastAt) : "—" },
    { key: "channels", value: state.channels != null ? String(state.channels) : "0" }
  ];
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "state.track";
  panel.style.display = "flex"; panel.style.flexDirection = "column";
  panel.style.gap = tokens.space[6] + "px"; panel.style.padding = tokens.space[7] + "px";
  panel.style.borderRadius = tokens.radius.lg + "px"; panel.style.border = "1px solid " + tokens.color.borderDefault;
  panel.style.background = tokens.color.surface;
  return panel;
}

const bundle = {
  async deriveOutputs({ node, inputs }) { return { state: node?.params?.state ?? inputs?.state ?? {} }; },
  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);
    const titleSlot = doc.createElement("div"); panel.appendChild(titleSlot);
    heading.mount(titleSlot, { level: 3, text: "Track" });
    const listSlot = doc.createElement("div"); panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, { entries: [], emptyMessage: "no state yet" });
    const statusSlot = doc.createElement("div"); panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "neutral", text: "no persist target" });
    return {
      async update({ node, outputs, ctx }) {
        listHandle.update({ entries: summarizeState(outputs?.state), emptyMessage: "no state yet" });
        statusHandle.update(readPersistStatus(node, ctx));
      }
    };
  }
};

export default withChoreography(bundle);
