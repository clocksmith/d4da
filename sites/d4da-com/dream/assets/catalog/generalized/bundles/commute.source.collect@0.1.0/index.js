import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import routeMap from "../../primitives/place.route-map.js";
import etaPill from "../../primitives/time.eta-pill.js";
import durationChip from "../../primitives/time.duration-chip.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.legs)) return value.legs;
    if (Array.isArray(value.routes)) return value.routes;
  }
  return [];
}

function pickPrimary(items) {
  if (!items.length) return null;
  const first = items[0];
  return first && typeof first === "object" ? first : null;
}

function legsFrom(item, items) {
  if (Array.isArray(item?.legs)) return item.legs;
  return items
    .filter((it) => it && typeof it === "object" && (it.from || it.to))
    .map((it) => ({
      from: String(it.from || "—"),
      to: String(it.to || "—"),
      mode: it.mode || "unknown",
      minutes: Number(it.minutes ?? it.minutesAway),
      distanceMeters: Number(it.distanceMeters)
    }));
}

function totalMinutes(item, legs) {
  const direct = Number(item?.totalMinutes ?? item?.tripMinutes ?? item?.minutes);
  if (Number.isFinite(direct)) return direct;
  let sum = 0;
  let any = false;
  for (const l of legs) {
    const m = Number(l?.minutes);
    if (Number.isFinite(m)) { sum += m; any = true; }
  }
  return any ? sum : NaN;
}

function readSourceStatus(node, ctx) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const fetchReq = reqs.find((r) => r?.type === "Net.Fetch" || r?.type === "Store.Read") || null;
  if (!fetchReq) return { state: "neutral", text: "no source request" };
  const out = fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null;
  if (!out) return { state: "pending", text: "fetching commute source" };
  if (out?.ok === false) return { state: "err", text: "source error" };
  return { state: "ok", text: "commute source loaded" };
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
  row.style.gap = tokens.space[5] + "px";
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

    const titleSlot = doc.createElement("div");
    panel.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Commute" });

    const mapSlot = doc.createElement("div");
    panel.appendChild(mapSlot);
    const mapHandle = routeMap.mount(mapSlot, { legs: [] });

    const metaRow = makeRow(doc, "flex-start");
    panel.appendChild(metaRow);
    const etaSlot = doc.createElement("div");
    metaRow.appendChild(etaSlot);
    const etaHandle = etaPill.mount(etaSlot, { label: "ETA" });
    const durSlot = doc.createElement("div");
    metaRow.appendChild(durSlot);
    const durHandle = durationChip.mount(durSlot, { label: "trip" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "fetching commute source" });

    const sensorPanel = attachSensorPanel(doc, panel);

    return {
      async update({ node, outputs, ctx }) {
        const items = asArray(outputs?.items);
        const primary = pickPrimary(items);
        const legs = legsFrom(primary || {}, items);
        const trip = totalMinutes(primary || {}, legs);
        const arrival = primary?.etaIso || primary?.arrivalIso || null;

        titleHandle.update({
          level: 3,
          text: items.length ? "Commute (" + items.length + " options)" : "Commute"
        });
        mapHandle.update({
          legs,
          totalMinutes: Number.isFinite(trip) ? trip : undefined
        });
        etaHandle.update({
          etaIso: arrival || undefined,
          minutesAway: arrival ? undefined : (Number.isFinite(trip) ? trip : undefined),
          label: "ETA",
          tone: arrival ? "default" : "muted"
        });
        durHandle.update({
          minutes: Number.isFinite(trip) ? trip : undefined,
          label: "trip",
          tone: Number.isFinite(trip) ? "default" : "muted"
        });
        statusHandle.update(readSourceStatus(node, ctx));
        sensorPanel.update(node, ctx);
      }
    };
  }
};

export default withChoreography(bundle);
