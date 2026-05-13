import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function fmtValue(v) {
  if (v == null) return "—";
  if (typeof v === "number") return Number.isFinite(v) ? v.toFixed(2) : "—";
  if (typeof v === "object") {
    try { return JSON.stringify(v); } catch (_) { return String(v); }
  }
  return String(v);
}

function signalEntries(value) {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.map((v, i) => ({ label: "signal_" + (i + 1), value: fmtValue(v) }));
  return Object.entries(value).map(([key, v]) => ({ key, value: fmtValue(v) }));
}

function readComputeStatus(node, ctx, signalsCount) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (signalsCount > 0) return { state: "ok", text: signalsCount + " signals extracted" };
    return { state: "neutral", text: "awaiting compute request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "extracting signals" };
  if (out?.ok === false) return { state: "err", text: "extract failed" };
  return { state: "ok", text: signalsCount + " signals extracted" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "xform.extract";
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
      signals: node?.params?.signals ?? inputs?.signals ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Extract" });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no signals extracted"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "extracting signals" });

    return {
      async update({ node, outputs, ctx }) {
        const entries = signalEntries(outputs?.signals);
        titleHandle.update({
          level: 3,
          text: entries.length ? "Extract (" + entries.length + " signals)" : "Extract"
        });
        listHandle.update({
          entries: entries.slice(0, 8),
          emptyMessage: "no signals extracted yet"
        });
        statusHandle.update(readComputeStatus(node, ctx, entries.length));
      }
    };
  }
};

export default withChoreography(bundle);
