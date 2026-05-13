import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import tempBadge from "../../primitives/data.temp-badge.js";
import conditionIcon from "../../primitives/data.condition-icon.js";
import forecastStrip from "../../primitives/data.forecast-strip.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.slots)) return value.slots;
    if (Array.isArray(value.hours)) return value.hours;
    if (Array.isArray(value.forecast)) return value.forecast;
  }
  return [];
}

function pickCurrent(items) {
  if (!items.length) return null;
  const first = items[0];
  if (!first || typeof first !== "object") return null;
  return first;
}

function readSourceStatus(node, ctx) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const fetchReq = reqs.find((r) => r?.type === "Net.Fetch" || r?.type === "Store.Read") || null;
  if (!fetchReq) return { state: "neutral", text: "no source request" };
  const out = fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null;
  if (!out) return { state: "pending", text: "fetching weather" };
  if (out?.ok === false) return { state: "err", text: "source error" };
  return { state: "ok", text: "weather loaded" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "source.collect";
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
      items: node?.params?.items ?? inputs?.items ?? null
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
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Weather" });

    const iconSlot = doc.createElement("div");
    header.appendChild(iconSlot);
    const iconHandle = conditionIcon.mount(iconSlot, { kind: "unknown", size: 28 });

    const currentRow = makeRow(doc, "flex-start");
    panel.appendChild(currentRow);
    const badgeSlot = doc.createElement("div");
    currentRow.appendChild(badgeSlot);
    const badgeHandle = tempBadge.mount(badgeSlot, { unit: "F" });

    const stripSlot = doc.createElement("div");
    panel.appendChild(stripSlot);
    const stripHandle = forecastStrip.mount(stripSlot, {
      slots: [],
      unit: "F",
      compact: true,
      emptyMessage: "waiting for forecast"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "fetching weather" });

    const sensorPanel = attachSensorPanel(doc, panel);

    return {
      async update({ node, outputs, ctx }) {
        const items = asArray(outputs?.items);
        const unit = node?.params?.unit === "C" ? "C" : "F";
        const current = pickCurrent(items);

        titleHandle.update({
          level: 3,
          text: items.length ? "Weather (" + items.length + " hours)" : "Weather"
        });
        iconHandle.update({
          kind: current?.kind || current?.conditions || "unknown",
          size: 28
        });
        badgeHandle.update({
          tempF: current?.tempF,
          tempC: current?.tempC,
          unit,
          conditions: current?.conditions,
          trend: current?.trend,
          showAlt: true
        });
        stripHandle.update({
          slots: items,
          unit,
          compact: true,
          emptyMessage: "no forecast slots yet"
        });
        statusHandle.update(readSourceStatus(node, ctx));
        sensorPanel.update(node, ctx);
      }
    };
  }
};

export default withChoreography(bundle);
