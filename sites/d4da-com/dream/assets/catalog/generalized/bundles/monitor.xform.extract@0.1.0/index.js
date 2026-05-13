import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function summaryEntries(value) {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).slice(0, 8).map(([k, v]) => ({ key: k, value: typeof v === "number" ? String(v) : (typeof v === "string" ? v.slice(0, 96) : JSON.stringify(v).slice(0, 96)) }));
}

function readComputeStatus(node, ctx, n) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) return n > 0 ? { state: "ok", text: n + " signals" } : { state: "neutral", text: "awaiting extraction" };
  const out = computeReq.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "extracting" };
  if (out?.ok === false) return { state: "err", text: "extract failed" };
  return { state: "ok", text: n + " signals" };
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
  async deriveOutputs({ node, inputs }) { return { signals: node?.params?.signals ?? inputs?.signals ?? null }; },
  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);
    const headerSlot = doc.createElement("div"); panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Extract" });
    const listSlot = doc.createElement("div"); panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, { entries: [], emptyMessage: "no signals yet" });
    const statusSlot = doc.createElement("div"); panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "extracting" });
    return {
      async update({ node, outputs, ctx }) {
        const entries = summaryEntries(outputs?.signals);
        titleHandle.update({ level: 3, text: entries.length ? `Extract (${entries.length})` : "Extract" });
        listHandle.update({ entries, emptyMessage: "no signals yet" });
        statusHandle.update(readComputeStatus(node, ctx, entries.length));
      }
    };
  }
};

export default withChoreography(bundle);
