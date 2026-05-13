import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function summarizeState(state) {
  if (!state || typeof state !== "object") return [];
  const out = [];
  if (state.subscriptionId) out.push({ label: "subscription", value: String(state.subscriptionId) });
  if (state.planId) out.push({ label: "plan id", value: String(state.planId) });
  if (state.status) out.push({ label: "status", value: String(state.status) });
  if (state.cadence) out.push({ label: "cadence", value: String(state.cadence) });
  if (state.lastDeliveredAt) out.push({ label: "last delivered", value: String(state.lastDeliveredAt) });
  if (state.nextDeliveryAt) out.push({ label: "next delivery", value: String(state.nextDeliveryAt) });
  if (state.deliveredCount != null) out.push({ label: "delivered", value: String(state.deliveredCount) });
  if (state.unreadCount != null) out.push({ label: "unread", value: String(state.unreadCount) });
  if (state.version != null) out.push({ label: "version", value: String(state.version) });
  if (state.updatedAt) out.push({ label: "updated", value: String(state.updatedAt) });
  return out.slice(0, 8);
}

function readPersistStatus(node, ctx, hasState) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const writeReq = reqs.find((r) => r?.type === "Store.Write") || null;
  const notifyReq = reqs.find((r) => r?.type === "Notify") || null;
  if (!writeReq && !notifyReq) {
    return hasState
      ? { state: "neutral", text: "state visible (no persist request)" }
      : { state: "pending", text: "awaiting plan state" };
  }
  const writeOut = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId) : null;
  const notifyOut = notifyReq?.effectId ? ctx?.outcomesByEffectId?.get?.(notifyReq.effectId) : null;
  if (writeReq && !writeOut) return { state: "pending", text: "persisting state" };
  if (writeOut?.ok === false) return { state: "err", text: "persist failed" };
  if (notifyReq && !notifyOut) return { state: "pending", text: "notifying subscribers" };
  if (notifyOut?.ok === false) return { state: "err", text: "notify failed" };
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
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Subscription" });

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
          text: state ? "Subscription (" + pairs.length + " fields)" : "Subscription"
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
