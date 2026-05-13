// data.key-value-list: a labeled definition list. Used to surface structured
// object fields (manifest details, plan parameters, prefs) without falling
// back to a JSON dump. Each entry is one row; an optional `hint` renders
// dimmer to the right of the value; an optional `tone` colors the value.
//
// Param shape:
//   { entries: [{ label: string, value: string|number, hint?: string,
//                 tone?: 'default'|'positive'|'warning'|'danger'|'muted'|'info' }],
//     emptyMessage?: string }
//   `items` accepted as alias for `entries`; per-entry `key` accepted as
//   alias for `label`. Tone maps to a CSS color via `--fg-tone-*` variables
//   with hex fallbacks for hosts without theming.

const toneFallback = {
  positive: "#38C77C",
  warning: "#E8B246",
  danger: "#E85850",
  muted: "rgba(233, 238, 247, 0.55)",
  info: "#8CA8E4"
};

function toneColor(tone) {
  if (!tone || tone === "default") return null;
  const fallback = toneFallback[tone];
  if (!fallback) return null;
  return "var(--fg-tone-" + tone + ", " + fallback + ")";
}

function normalizeEntries(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const e of raw) {
    if (e == null) continue;
    if (typeof e === "string") {
      out.push({ label: e, value: "" });
      continue;
    }
    if (typeof e !== "object") continue;
    const label = String(e.label ?? e.key ?? "").trim();
    if (!label) continue;
    out.push({
      label,
      value: e.value == null ? "" : (typeof e.value === "object" ? JSON.stringify(e.value) : String(e.value)),
      hint: e.hint == null ? "" : String(e.hint),
      tone: typeof e.tone === "string" ? e.tone : null
    });
  }
  return out;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("dl");
    wrap.className = "prim-kv-list";
    wrap.style.display = "grid";
    wrap.style.gridTemplateColumns = "auto 1fr";
    wrap.style.gap = "4px 16px";
    wrap.style.margin = "0";
    wrap.style.fontSize = "13px";
    wrap.style.color = "var(--fg, #e9eef7)";

    const empty = doc.createElement("div");
    empty.className = "prim-kv-list__empty";
    empty.style.gridColumn = "1 / -1";
    empty.style.padding = "8px 0";
    empty.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    empty.style.fontStyle = "italic";

    function render(p) {
      const entries = normalizeEntries(p?.entries ?? p?.items);
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);

      if (!entries.length) {
        empty.textContent = String(p?.emptyMessage || "no entries");
        wrap.appendChild(empty);
        return;
      }

      for (const entry of entries) {
        const dt = doc.createElement("dt");
        dt.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
        dt.style.font = "500 11px/1.4 var(--font-b, system-ui, sans-serif)";
        dt.style.letterSpacing = "0.04em";
        dt.style.textTransform = "uppercase";
        dt.style.alignSelf = "center";
        dt.textContent = entry.label;
        wrap.appendChild(dt);

        const dd = doc.createElement("dd");
        dd.style.margin = "0";
        dd.style.font = "500 13px/1.4 var(--font-a, system-ui, sans-serif)";
        dd.style.fontVariantNumeric = "tabular-nums";
        dd.style.display = "flex";
        dd.style.gap = "8px";
        dd.style.alignItems = "baseline";
        dd.style.justifyContent = "space-between";

        const valueEl = doc.createElement("span");
        valueEl.textContent = entry.value === "" ? "—" : entry.value;
        if (entry.value === "") valueEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
        const toneCol = toneColor(entry.tone);
        if (toneCol) valueEl.style.color = toneCol;
        dd.appendChild(valueEl);

        if (entry.hint) {
          const hintEl = doc.createElement("span");
          hintEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
          hintEl.style.fontSize = "12px";
          hintEl.textContent = entry.hint;
          dd.appendChild(hintEl);
        }
        wrap.appendChild(dd);
      }
    }

    render(params || {});
    root.appendChild(wrap);

    return {
      update(next) { render(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
