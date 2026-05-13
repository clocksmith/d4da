import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import rsvpPill from "../../primitives/social.rsvp-pill.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asState(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  return null;
}

function rsvpCounts(state) {
  const direct = state?.rsvp;
  if (direct && typeof direct === "object") {
    return {
      yes: Number(direct.yes ?? 0) || 0,
      no: Number(direct.no ?? 0) || 0,
      maybe: Number(direct.maybe ?? 0) || 0,
      pending: Number(direct.pending ?? 0) || 0
    };
  }
  const list = Array.isArray(state?.responses) ? state.responses
    : Array.isArray(state?.rsvps) ? state.rsvps
    : [];
  const out = { yes: 0, no: 0, maybe: 0, pending: 0 };
  for (const r of list) {
    const s = String(r?.status || "").toLowerCase();
    if (s === "yes") out.yes += 1;
    else if (s === "no") out.no += 1;
    else if (s === "maybe") out.maybe += 1;
    else out.pending += 1;
  }
  return out;
}

function summarizeState(state) {
  if (!state) return [];
  const out = [];
  if (state.eventId) out.push({ label: "event id", value: String(state.eventId) });
  if (state.planId) out.push({ label: "plan id", value: String(state.planId) });
  if (state.version != null) out.push({ label: "version", value: String(state.version) });
  if (state.status) out.push({ label: "status", value: String(state.status) });
  if (state.updatedAt) out.push({ label: "updated", value: String(state.updatedAt) });
  if (state.invitedCount != null) out.push({ label: "invited", value: String(state.invitedCount) });
  return out.slice(0, 6);
}

function readPersistStatus(node, ctx, hasState) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const writeReq = reqs.find((r) => r?.type === "Store.Write") || null;
  if (!writeReq) {
    return hasState
      ? { state: "neutral", text: "state visible (no persist request)" }
      : { state: "pending", text: "awaiting invite state" };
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

    const pillsSlot = doc.createElement("div");
    pillsSlot.style.display = "flex";
    pillsSlot.style.flexWrap = "wrap";
    pillsSlot.style.gap = tokens.space[3] + "px";
    panel.appendChild(pillsSlot);

    const yesSlot = doc.createElement("div");
    pillsSlot.appendChild(yesSlot);
    const yesHandle = rsvpPill.mount(yesSlot, { status: "yes", count: 0 });

    const noSlot = doc.createElement("div");
    pillsSlot.appendChild(noSlot);
    const noHandle = rsvpPill.mount(noSlot, { status: "no", count: 0 });

    const maybeSlot = doc.createElement("div");
    pillsSlot.appendChild(maybeSlot);
    const maybeHandle = rsvpPill.mount(maybeSlot, { status: "maybe", count: 0 });

    const pendingSlot = doc.createElement("div");
    pillsSlot.appendChild(pendingSlot);
    const pendingHandle = rsvpPill.mount(pendingSlot, { status: "pending", count: 0 });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, { entries: [], emptyMessage: "no state payload yet" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "awaiting invite state" });

    return {
      async update({ node, outputs, ctx }) {
        const state = asState(outputs?.state);
        const pairs = summarizeState(state);
        const counts = rsvpCounts(state || {});

        yesHandle.update({ status: "yes", count: counts.yes });
        noHandle.update({ status: "no", count: counts.no });
        maybeHandle.update({ status: "maybe", count: counts.maybe });
        pendingHandle.update({ status: "pending", count: counts.pending });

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
