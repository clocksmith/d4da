import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function summarizeState(state) {
  if (!state || typeof state !== "object") return [];
  const out = [];
  if (state.planId) out.push({ label: "plan id", value: String(state.planId) });
  if (state.version != null) out.push({ label: "version", value: String(state.version) });
  if (state.status) out.push({ label: "status", value: String(state.status) });
  if (state.location) out.push({ label: "location", value: String(state.location) });
  if (state.window) out.push({ label: "window", value: String(state.window) });
  if (state.conditions) out.push({ label: "conditions", value: String(state.conditions) });
  if (state.updatedAt) out.push({ label: "updated", value: String(state.updatedAt) });
  return out.slice(0, 6);
}

function readPersistStatus(node, ctx, hasState) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const writeReq = reqs.find((r) => r?.type === "Store.Write") || null;
  if (!writeReq) {
    return hasState
      ? { state: "neutral", text: "state visible (no persist request)" }
      : { state: "pending", text: "awaiting plan state" };
  }
  const out = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId) : null;
  if (!out) return { state: "pending", text: "persisting state" };
  if (out?.ok === false) return { state: "err", text: "persist failed" };
  return { state: "ok", text: "state persisted" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "state.track";
  panel.style.display = "flex";
  panel.style.flexDirection = "column";
  panel.style.gap = tokens.space[6] + "px";
  panel.style.padding = tokens.space[7] + "px";
  panel.style.borderRadius = tokens.radius.lg + "px";
  panel.style.border = "1px solid " + tokens.color.borderDefault;
  panel.style.background = tokens.color.surface;
  return panel;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      state: node?.params?.state ?? inputs?.state ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "State" });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no state payload yet"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "awaiting plan state" });

    return {
      async update({ node, outputs, ctx }) {
        const state = outputs?.state && typeof outputs.state === "object" ? outputs.state : null;
        const pairs = summarizeState(state);
        titleHandle.update({
          level: 3,
          text: state ? "State (" + pairs.length + " fields)" : "State"
        });
        listHandle.update({
          entries: pairs,
          emptyMessage: state ? "state has no recognized fields" : "no state payload yet"
        });
        statusHandle.update(readPersistStatus(node, ctx, !!state));
      }
    };
  }
};

export default withChoreography(bundle);
