import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asSignals(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  return {};
}

function fmtValue(v) {
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.length + " items";
  if (typeof v === "object") {
    try { return JSON.stringify(v); } catch (_) { return "[object]"; }
  }
  return String(v);
}

function entriesFromSignals(signals) {
  const out = [];
  for (const k of Object.keys(signals)) {
    out.push({ label: k, value: fmtValue(signals[k]) });
    if (out.length >= 8) break;
  }
  return out;
}

function readExtractStatus(node, ctx, count) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (count > 0) return { state: "ok", text: count + " signals extracted" };
    return { state: "neutral", text: "awaiting extract request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "extracting signals" };
  if (out?.ok === false) return { state: "err", text: "extract failed" };
  return { state: "ok", text: count + " signals extracted" };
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
    const listHandle = keyValueList.mount(listSlot, { entries: [], emptyMessage: "no signals yet" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "extracting signals" });

    return {
      async update({ node, outputs, ctx }) {
        const signals = asSignals(outputs?.signals);
        const entries = entriesFromSignals(signals);
        titleHandle.update({
          level: 3,
          text: entries.length ? "Extract (" + entries.length + " fields)" : "Extract"
        });
        listHandle.update({
          entries,
          emptyMessage: entries.length ? "no signals" : "no invite signals yet"
        });
        statusHandle.update(readExtractStatus(node, ctx, entries.length));
      }
    };
  }
};

export default withChoreography(bundle);
