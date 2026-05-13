import { readSignals, pickListLimit } from "./intent-signal-helpers.js";

export function el(doc, tag, className = "", text = null) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

export function clear(node) {
  while (node?.firstChild) node.removeChild(node.firstChild);
}

export function summarizeValue(value) {
  if (value == null) return "none";
  if (Array.isArray(value)) return `${value.length} item(s)`;
  if (typeof value === "object") return `${Object.keys(value).length} field(s)`;
  const raw = String(value);
  return raw.length > 96 ? `${raw.slice(0, 93)}...` : raw;
}

export function summarizeEffectTypes(reqs) {
  const counts = new Map();
  for (const req of Array.isArray(reqs) ? reqs : []) {
    const type = String(req?.type || "unknown");
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([type, count]) => `${type} x${count}`).join(" · ") || "none";
}

export function countResolvedEffects(reqs, outcomesByEffectId) {
  let resolved = 0;
  for (const req of Array.isArray(reqs) ? reqs : []) {
    const effectId = String(req?.effectId || "");
    if (effectId && outcomesByEffectId?.get?.(effectId)) resolved += 1;
  }
  return resolved;
}

export function anyEffectFailed(reqs, outcomesByEffectId) {
  for (const req of Array.isArray(reqs) ? reqs : []) {
    const effectId = String(req?.effectId || "");
    if (effectId && outcomesByEffectId?.get?.(effectId)?.ok === false) return true;
  }
  return false;
}

export function rowsFromValue(value, limit = 6) {
  const cap = Math.max(2, Number.isFinite(limit) ? Math.floor(limit) : 6);
  if (Array.isArray(value)) {
    return value.slice(0, cap).map((row, idx) => {
      if (row && typeof row === "object") {
        return {
          label: String(row.label || row.title || row.name || row.id || `item ${idx + 1}`),
          value: String(row.value ?? row.text ?? row.summary ?? row.status ?? summarizeValue(row))
        };
      }
      return { label: `item ${idx + 1}`, value: String(row) };
    });
  }
  if (value && typeof value === "object") {
    return Object.entries(value).slice(0, cap).map(([key, val]) => ({
      label: key,
      value: summarizeValue(val)
    }));
  }
  if (value != null) return [{ label: "value", value: String(value) }];
  return [];
}

export function createFlagshipLifecycleBundle({
  family,
  title,
  outputKey,
  inputKey = outputKey,
  role,
  emptyText,
  valueLabel = "value"
}) {
  return {
    async deriveOutputs({ node, inputs }) {
      return {
        [outputKey]: node?.params?.[outputKey] ?? inputs?.[inputKey] ?? null
      };
    },

    async mount({ root }) {
      const panel = mountFlagshipPanel(root, {
        family,
        role,
        title,
        emptyText
      });

      return {
        async update({ node, inputs, outputs, ctx }) {
          const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
          const value = outputs?.[outputKey] ?? null;
          const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
          const failed = anyEffectFailed(reqs, ctx?.outcomesByEffectId);
          const status = failed ? "error" : (value ? "success" : (reqs.length > 0 && resolved < reqs.length ? "loading" : "empty"));
          const signals = readSignals(node);
          const itemLimit = pickListLimit(signals, { dense: 12, sparse: 3, compact: 4, detailed: 10, normal: 6 });
          panel.update({
            title: value ? `${title} ready` : title,
            subtitle: reqs.length ? `effects ${resolved}/${reqs.length}` : emptyText,
            status,
            metrics: [
              { label: valueLabel, value: summarizeValue(value) },
              { label: "effects", value: summarizeEffectTypes(reqs) },
              { label: "resolved", value: `${resolved}/${reqs.length}` }
            ],
            items: rowsFromValue(value, itemLimit),
            emptyMessage: status === "loading" ? `${title} is waiting on upstream data.` : emptyText,
            debug: { inputs, outputs, effectRequests: reqs }
          });
        }
      };
    }
  };
}

export function mountFlagshipPanel(root, {
  family,
  role = "planner.compose",
  title = "Plan",
  emptyText = "No plan yet"
} = {}) {
  const doc = root.ownerDocument;
  const panel = el(doc, "section", "flagship-panel");
  panel.dataset.bundleRole = role;
  panel.dataset.family = String(family || "flagship");
  panel.dataset.visualQuality = "flagship-curated";
  panel.style.display = "grid";
  panel.style.gap = "12px";
  panel.style.padding = "14px";
  panel.style.borderRadius = "var(--radius-md, 12px)";
  panel.style.border = "1px solid var(--border, rgba(31, 41, 55, 0.14))";
  panel.style.background = "var(--surface, rgba(255, 255, 255, 0.9))";
  panel.style.boxShadow = "var(--shadow-sm, 0 8px 24px rgba(15, 23, 42, 0.08))";
  panel.style.color = "var(--fg, #172033)";
  panel.style.minWidth = "0";
  root.appendChild(panel);

  const header = el(doc, "div", "flagship-panel-header");
  header.style.display = "flex";
  header.style.justifyContent = "space-between";
  header.style.alignItems = "flex-start";
  header.style.gap = "10px";
  header.style.minWidth = "0";
  panel.appendChild(header);

  const copy = el(doc, "div");
  copy.style.minWidth = "0";
  header.appendChild(copy);

  const titleNode = el(doc, "div", "flagship-panel-title", title);
  titleNode.style.font = "700 16px/1.25 var(--font-a, system-ui)";
  copy.appendChild(titleNode);

  const subtitleNode = el(doc, "div", "flagship-panel-subtitle", emptyText);
  subtitleNode.style.font = "12px/1.35 var(--font-b, system-ui)";
  subtitleNode.style.color = "var(--fg-muted, rgba(23, 32, 51, 0.66))";
  subtitleNode.style.marginTop = "3px";
  copy.appendChild(subtitleNode);

  const statusNode = el(doc, "div", "flagship-panel-status", "empty");
  statusNode.style.flex = "0 0 auto";
  statusNode.style.borderRadius = "999px";
  statusNode.style.padding = "5px 8px";
  statusNode.style.font = "600 11px/1 var(--font-b, system-ui)";
  statusNode.style.background = "var(--accent-soft, rgba(37, 99, 235, 0.12))";
  statusNode.style.color = "var(--accent, #2563eb)";
  header.appendChild(statusNode);

  const metricsNode = el(doc, "div", "flagship-panel-metrics");
  metricsNode.style.display = "grid";
  metricsNode.style.gridTemplateColumns = "repeat(auto-fit, minmax(112px, 1fr))";
  metricsNode.style.gap = "8px";
  panel.appendChild(metricsNode);

  const listNode = el(doc, "div", "flagship-panel-list");
  listNode.style.display = "grid";
  listNode.style.gap = "7px";
  panel.appendChild(listNode);

  const debugNode = el(doc, "details", "flagship-panel-debug");
  const summary = el(doc, "summary", "", "debug");
  const pre = el(doc, "pre", "mono", "—");
  pre.style.maxHeight = "180px";
  pre.style.overflow = "auto";
  debugNode.appendChild(summary);
  debugNode.appendChild(pre);
  panel.appendChild(debugNode);

  function renderMetrics(metrics) {
    clear(metricsNode);
    for (const item of Array.isArray(metrics) ? metrics : []) {
      const card = el(doc, "div", "flagship-panel-metric");
      card.style.border = "1px solid var(--border, rgba(31, 41, 55, 0.12))";
      card.style.borderRadius = "var(--radius-sm, 8px)";
      card.style.padding = "9px";
      card.style.minWidth = "0";
      const label = el(doc, "div", "", item?.label || "metric");
      label.style.font = "11px/1.2 var(--font-b, system-ui)";
      label.style.color = "var(--fg-muted, rgba(23, 32, 51, 0.62))";
      const value = el(doc, "div", "", item?.value ?? "—");
      value.style.font = "700 18px/1.2 var(--font-a, system-ui)";
      value.style.marginTop = "4px";
      card.appendChild(label);
      card.appendChild(value);
      metricsNode.appendChild(card);
    }
  }

  function renderItems(items, emptyMessage) {
    clear(listNode);
    const rows = Array.isArray(items) ? items.filter(Boolean) : [];
    if (!rows.length) {
      const empty = el(doc, "div", "flagship-panel-empty", emptyMessage || emptyText);
      empty.style.border = "1px dashed var(--border, rgba(31, 41, 55, 0.2))";
      empty.style.borderRadius = "var(--radius-sm, 8px)";
      empty.style.padding = "10px";
      empty.style.color = "var(--fg-muted, rgba(23, 32, 51, 0.66))";
      listNode.appendChild(empty);
      return;
    }
    for (const item of rows) {
      const row = el(doc, "div", "flagship-panel-row");
      row.style.display = "grid";
      row.style.gridTemplateColumns = "minmax(0, 1fr) auto";
      row.style.gap = "8px";
      row.style.alignItems = "center";
      const label = el(doc, "div", "", item?.label || item?.title || "item");
      label.style.minWidth = "0";
      const value = el(doc, "div", "", item?.value ?? item?.meta ?? "");
      value.style.color = "var(--fg-muted, rgba(23, 32, 51, 0.62))";
      value.style.font = "12px/1.2 var(--font-b, system-ui)";
      row.appendChild(label);
      row.appendChild(value);
      listNode.appendChild(row);
    }
  }

  return {
    update({
      title: nextTitle = title,
      subtitle = emptyText,
      status = "empty",
      metrics = [],
      items = [],
      emptyMessage = emptyText,
      debug = null
    } = {}) {
      titleNode.textContent = String(nextTitle);
      subtitleNode.textContent = String(subtitle);
      statusNode.textContent = String(status);
      panel.dataset.state = String(status);
      renderMetrics(metrics);
      renderItems(items, emptyMessage);
      if (debug !== null) {
        try { pre.textContent = JSON.stringify(debug, null, 2); }
        catch { pre.textContent = String(debug); }
      }
    }
  };
}
