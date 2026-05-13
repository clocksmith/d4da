import { withChoreography } from "../_shared/choreography.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";
import { synthesizeRestaurants } from "../_shared/friday-synth-fallback.js";

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function parseRestaurants(outcomeEntry) {
  const providerRows = Array.isArray(outcomeEntry?.outcome?.items) ? outcomeEntry.outcome.items : null;
  if (providerRows) {
    return providerRows
      .filter((row) => row && typeof row === "object")
      .map((row) => ({
        id: String(row.id || row.restaurantId || ""),
        name: String(row.name || row.title || ""),
        cuisine: String(row.cuisine || ""),
        priceTier: Number(row.priceTier),
        rating: Number(row.rating),
        lat: Number(row.lat),
        lon: Number(row.lon),
        avgDinnerMinutes: Number(row.avgDinnerMinutes)
      }))
      .filter((row) => row.id || row.name);
  }

  const text = String(outcomeEntry?.outcome?.text || "");
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return parsed.map((row, idx) => ({
        id: `row_${idx + 1}`,
        name: String(row?.name || row?.display_name || "").split(",")[0] || `Restaurant ${idx + 1}`,
        cuisine: String(row?.type || row?.class || "restaurant"),
        priceTier: 2,
        rating: 4.0,
        lat: Number(row?.lat),
        lon: Number(row?.lon),
        avgDinnerMinutes: 75
      }));
    }
    const rows = Array.isArray(parsed?.restaurants) ? parsed.restaurants : [];
    return rows.filter((r) => r && typeof r === "object");
  } catch {
    return [];
  }
}

function statusLabel(outcomeEntry, noun) {
  if (!outcomeEntry) return `${noun}: pending`;
  if (outcomeEntry?.ok === false) return `${noun}: error`;
  const status = Number(outcomeEntry?.outcome?.status);
  if (Number.isFinite(status)) return `${noun}: ${status}`;
  return `${noun}: ok`;
}

function priceLabel(tier) {
  const n = Number(tier);
  if (!Number.isFinite(n) || n <= 0) return "—";
  return "$".repeat(Math.max(1, Math.min(4, Math.floor(n))));
}

function setChip(container, label, value) {
  const chip = el("span");
  chip.style.display = "inline-flex";
  chip.style.alignItems = "center";
  chip.style.gap = "6px";
  chip.style.padding = "4px 8px";
  chip.style.border = "1px solid rgba(233, 238, 247, 0.2)";
  chip.style.borderRadius = "999px";
  chip.style.fontFamily = "var(--font-b)";
  chip.style.fontSize = "11px";
  chip.style.lineHeight = "1";
  chip.textContent = `${label}: ${value}`;
  container.appendChild(chip);
}

const bundle = {
  async deriveOutputs({ node, ctx }) {
    const selection = node?.params?.selection ?? {};
    const restaurantId = String(selection?.restaurantId || "");
    const providerReq = findEffectRequest(node, "Provider.Read");
    const fetchReq = findEffectRequest(node, "Net.Fetch");
    const outcomeEntry = providerReq?.effectId
      ? ctx?.outcomesByEffectId?.get?.(providerReq.effectId)
      : (fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null);
    const rows = parseRestaurants(outcomeEntry);
    const selected = rows.find((r) => String(r?.id || "") === restaurantId) || rows[0] || null;
    const resolvedSelection = selected
      ? {
        ...selection,
        restaurantId: String(selected.id || restaurantId || ""),
        name: selected.name || null,
        lat: Number.isFinite(selected.lat) ? selected.lat : null,
        lon: Number.isFinite(selected.lon) ? selected.lon : null
      }
      : (selection || null);
    return {
      selection: resolvedSelection,
      time: node?.params?.time ?? null
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Restaurant selection"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const title = el("div");
    title.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(title);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const chips = el("div");
    chips.style.display = "flex";
    chips.style.flexWrap = "wrap";
    chips.style.gap = "8px";
    card.appendChild(chips);

    const status = el("div");
    status.style.display = "grid";
    status.style.gridTemplateColumns = "1fr";
    status.style.gap = "6px";
    card.appendChild(status);

    const fetchStatus = el("div", "ui-row");
    const fetchTitle = el("span", "ui-row-title", "Catalog fetch");
    const fetchMeta = el("span", "ui-row-meta");
    fetchStatus.appendChild(fetchTitle);
    fetchStatus.appendChild(fetchMeta);
    status.appendChild(fetchStatus);

    const saveStatus = el("div", "ui-row");
    const saveTitle = el("span", "ui-row-title", "Selection persist");
    const saveMeta = el("span", "ui-row-meta");
    saveStatus.appendChild(saveTitle);
    saveStatus.appendChild(saveMeta);
    status.appendChild(saveStatus);

    const sensorPanel = attachSensorPanel(root.ownerDocument, card);

    return {
      async update({ node, ctx }) {
        const selection = node?.params?.selection ?? {};
        const restaurantId = String(selection?.restaurantId || "");

        const providerReq = findEffectRequest(node, "Provider.Read");
        const fetchReq = findEffectRequest(node, "Net.Fetch");
        const saveReq = findEffectRequest(node, "Store.Write");
        const fetchOutcomeEntry = providerReq?.effectId
          ? ctx?.outcomesByEffectId?.get?.(providerReq.effectId)
          : (fetchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(fetchReq.effectId) : null);
        const saveOutcomeEntry = saveReq?.effectId ? ctx?.outcomesByEffectId?.get?.(saveReq.effectId) : null;

        // Density signal biases the synth limit so "dense" intents emit
        // more options to compare and "sparse" intents emit fewer.
        const signals = node?.params?.intentSignals || null;
        const density = String(signals?.density || "normal");
        const viewMode = String(signals?.viewScope?.mode || "default");
        const synthLimit = density === "dense" ? 12 : (density === "sparse" ? 4 : (viewMode === "compact" ? 6 : 10));
        let rows = parseRestaurants(fetchOutcomeEntry);
        let usedSynthFallback = false;
        if (!rows.length) {
          rows = synthesizeRestaurants({ seed: String(node?.nodeId || node?.componentId || "restaurant"), limit: synthLimit });
          usedSynthFallback = true;
        }
        const selected = rows.find((r) => String(r?.id || "") === restaurantId) || rows[0] || null;
        const resolvedRestaurantId = String(selected?.id || restaurantId || "");

        title.textContent = selected?.name || (resolvedRestaurantId ? `Restaurant ${resolvedRestaurantId}` : "Restaurant not selected");
        subtitle.textContent = selected
          ? `${selected.cuisine || "unknown cuisine"} · ${selected.avgDinnerMinutes || "?"} min dinner`
          : "Waiting for selected venue details";

        clearEl(chips);
        setChip(chips, "ID", resolvedRestaurantId || "—");
        setChip(chips, "Rating", Number.isFinite(selected?.rating) ? String(selected.rating) : "—");
        setChip(chips, "Price", priceLabel(selected?.priceTier));

        fetchMeta.textContent = usedSynthFallback ? "fetch: synth" : statusLabel(fetchOutcomeEntry, "fetch");
        saveMeta.textContent = statusLabel(saveOutcomeEntry, "save");
        sensorPanel.update(node, ctx);
      }
    };
  }
};

export default withChoreography(bundle);
