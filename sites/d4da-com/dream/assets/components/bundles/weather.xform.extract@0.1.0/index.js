import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import tempBadge from "../../primitives/data.temp-badge.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function fmtNumber(v, digits = 1) {
  if (v == null) return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

function signalEntries(value) {
  if (!value || typeof value !== "object") return [];
  const out = [];
  if (value.high != null) out.push({ label: "high", value: fmtNumber(value.high, 0) + "°" });
  if (value.low != null) out.push({ label: "low", value: fmtNumber(value.low, 0) + "°" });
  if (value.humidity != null) {
    const h = Number(value.humidity);
    const pct = h <= 1 ? Math.round(h * 100) : Math.round(h);
    out.push({ label: "humidity", value: pct + "%" });
  }
  if (value.windMph != null) out.push({ label: "wind", value: fmtNumber(value.windMph, 0) + " mph" });
  if (value.windKph != null && value.windMph == null) {
    out.push({ label: "wind", value: fmtNumber(value.windKph, 0) + " kph" });
  }
  if (value.precipPct != null) {
    const p = Number(value.precipPct);
    const pct = p <= 1 ? Math.round(p * 100) : Math.round(p);
    out.push({ label: "precip", value: pct + "%" });
  }
  if (value.uvIndex != null) out.push({ label: "uv index", value: fmtNumber(value.uvIndex, 0) });
  if (value.pressureMb != null) out.push({ label: "pressure", value: fmtNumber(value.pressureMb, 0) + " mb" });
  if (value.dewPointF != null) out.push({ label: "dew point", value: fmtNumber(value.dewPointF, 0) + "°F" });
  if (value.conditions) out.push({ label: "conditions", value: String(value.conditions) });
  return out;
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

function makeRow(doc, justify) {
  const row = doc.createElement("div");
  row.style.display = "flex";
  row.style.alignItems = "center";
  row.style.justifyContent = justify || "space-between";
  row.style.gap = tokens.space[6] + "px";
  return row;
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

    const header = makeRow(doc, "space-between");
    panel.appendChild(header);

    const titleSlot = doc.createElement("div");
    header.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Extract" });

    const badgeSlot = doc.createElement("div");
    header.appendChild(badgeSlot);
    const badgeHandle = tempBadge.mount(badgeSlot, { unit: "F" });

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
        const signals = outputs?.signals && typeof outputs.signals === "object" ? outputs.signals : null;
        const entries = signalEntries(signals);

        titleHandle.update({
          level: 3,
          text: entries.length ? "Extract (" + entries.length + " signals)" : "Extract"
        });
        badgeHandle.update({
          tempF: signals?.high,
          unit: "F",
          conditions: signals?.conditions,
          trend: signals?.trend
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
