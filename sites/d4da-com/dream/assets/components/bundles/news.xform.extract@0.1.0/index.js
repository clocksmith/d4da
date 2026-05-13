import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import bullets from "../../primitives/data.bullets.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asSignals(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

function summaryItems(signals) {
  if (!signals) return [];
  const raw = Array.isArray(signals.summaries) ? signals.summaries
    : Array.isArray(signals.takeaways) ? signals.takeaways
    : Array.isArray(signals.bullets) ? signals.bullets
    : Array.isArray(signals.points) ? signals.points
    : [];
  const out = [];
  for (const r of raw) {
    if (r == null) continue;
    if (typeof r === "string") { out.push({ text: r, kind: "neutral" }); continue; }
    if (typeof r !== "object") continue;
    const text = String(r.text ?? r.summary ?? r.label ?? "").trim();
    if (!text) continue;
    const kind = r.kind || (r.tone === "positive" ? "positive" : r.tone === "negative" ? "negative" : "insight");
    out.push({ text, kind, hint: r.hint == null ? "" : String(r.hint) });
  }
  return out.slice(0, 8);
}

function metaEntries(signals) {
  if (!signals) return [];
  const out = [];
  if (signals.articleCount != null) out.push({ label: "articles", value: String(signals.articleCount) });
  if (signals.topicCount != null) out.push({ label: "topics", value: String(signals.topicCount) });
  if (signals.window) out.push({ label: "window", value: String(signals.window) });
  if (signals.language) out.push({ label: "language", value: String(signals.language) });
  if (signals.extractedAt) out.push({ label: "extracted", value: String(signals.extractedAt) });
  if (Array.isArray(signals.entities)) {
    out.push({ label: "entities", value: signals.entities.slice(0, 4).join(", ") });
  }
  return out.slice(0, 6);
}

function readExtractStatus(node, ctx, summaryCount) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    if (summaryCount > 0) return { state: "ok", text: summaryCount + " summaries extracted" };
    return { state: "neutral", text: "awaiting extract request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "extracting summaries" };
  if (out?.ok === false) return { state: "err", text: "extract failed" };
  // Phase 1A: when html.extract.v0 surfaces a title, prefer it as the status
  // line; otherwise fall back to the summary count for backward compatibility.
  const opId = String(computeReq?.args?.opId || "");
  if (opId === "html.extract.v0") {
    const value = out?.outcome ?? out?.value ?? out;
    const title = value && typeof value === "object" ? String(value.title || "") : "";
    if (title) return { state: "ok", text: `extracted "${title}"` };
  }
  return { state: "ok", text: summaryCount + " summaries extracted" };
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

    const summarySlot = doc.createElement("div");
    panel.appendChild(summarySlot);
    const summaryHandle = bullets.mount(summarySlot, {
      items: [],
      emptyMessage: "no summaries extracted"
    });

    const metaSlot = doc.createElement("div");
    panel.appendChild(metaSlot);
    const metaHandle = keyValueList.mount(metaSlot, {
      entries: [],
      emptyMessage: "no signal metadata"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "extracting summaries" });

    return {
      async update({ node, outputs, ctx }) {
        const signals = asSignals(outputs?.signals);
        const summaries = summaryItems(signals);
        const meta = metaEntries(signals);

        titleHandle.update({
          level: 3,
          text: summaries.length ? "Extract (" + summaries.length + " summaries)" : "Extract"
        });
        summaryHandle.update({
          items: summaries,
          emptyMessage: signals ? "no summaries in signals" : "no summaries extracted yet"
        });
        metaHandle.update({
          entries: meta,
          emptyMessage: signals ? "no metadata fields" : "no signal metadata"
        });
        statusHandle.update(readExtractStatus(node, ctx, summaries.length));
      }
    };
  }
};

export default withChoreography(bundle);
