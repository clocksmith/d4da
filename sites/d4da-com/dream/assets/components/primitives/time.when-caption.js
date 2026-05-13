import { tokens } from "../../ui/tokens.js";

/**
 * WhenCaption
 * @typedef {Object} WhenCaptionParams
 * @property {string} iso
 * @property {string} [nowIso]
 * @property {('auto'|'relative-only'|'absolute-only'|'both')} [mode]
 * @property {('date'|'datetime'|'time'|'auto')} [absoluteFormat]
 * @property {string} [joiner]
 * @property {boolean} [verbose]
 */

function fmtAbsolute(iso, fmt, sameDay) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  if (fmt === "time") return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (fmt === "date") return d.toLocaleDateString([], { month: "short", day: "numeric" });
  if (fmt === "datetime") return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (sameDay) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function fmtRelative(deltaSec, verbose) {
  if (!Number.isFinite(deltaSec)) return "";
  const future = deltaSec > 0;
  const a = Math.abs(deltaSec);

  let n;
  let unit;
  if (a < 45) { n = Math.round(a); unit = verbose ? (n === 1 ? "second" : "seconds") : "s"; }
  else if (a < 3600) { n = Math.round(a / 60); unit = verbose ? (n === 1 ? "minute" : "minutes") : "m"; }
  else if (a < 86400) { n = Math.round(a / 3600); unit = verbose ? (n === 1 ? "hour" : "hours") : "h"; }
  else if (a < 86400 * 30) { n = Math.round(a / 86400); unit = verbose ? (n === 1 ? "day" : "days") : "d"; }
  else if (a < 86400 * 365) { n = Math.round(a / (86400 * 30)); unit = verbose ? (n === 1 ? "month" : "months") : "mo"; }
  else { n = Math.round(a / (86400 * 365)); unit = verbose ? (n === 1 ? "year" : "years") : "y"; }

  const body = verbose ? n + " " + unit : n + unit;
  return future ? "in " + body : body + " ago";
}

function isSameLocalDay(aIso, bIso) {
  const a = new Date(aIso);
  const b = new Date(bIso);
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime())) return false;
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const cap = doc.createElement("span");
    cap.className = "prim-when-caption";
    cap.style.display = "inline-flex";
    cap.style.alignItems = "baseline";
    cap.style.gap = tokens.space[3] + "px";
    cap.style.fontFamily = tokens.type.fontB;
    cap.style.fontSize = tokens.type.size.xs + "px";
    cap.style.fontWeight = String(tokens.type.weight.medium);
    cap.style.lineHeight = String(tokens.type.lineHeight.snug);
    cap.style.color = tokens.color.fgTertiary;
    cap.style.fontVariantNumeric = "tabular-nums";

    const relEl = doc.createElement("span");
    relEl.style.color = tokens.color.fgPrimary;
    relEl.style.fontWeight = String(tokens.type.weight.semibold);
    cap.appendChild(relEl);

    const sepEl = doc.createElement("span");
    sepEl.style.color = tokens.color.fgTertiary;
    cap.appendChild(sepEl);

    const absEl = doc.createElement("span");
    cap.appendChild(absEl);

    function apply(p) {
      const iso = String(p?.iso || "");
      if (!iso) {
        relEl.textContent = "—";
        relEl.style.display = "";
        sepEl.style.display = "none";
        absEl.style.display = "none";
        cap.title = "";
        return;
      }

      const t = new Date(iso).getTime();
      if (!Number.isFinite(t)) {
        relEl.textContent = "—";
        relEl.style.display = "";
        sepEl.style.display = "none";
        absEl.style.display = "none";
        cap.title = iso;
        return;
      }

      const nowIso = p?.nowIso || new Date().toISOString();
      const nowMs = new Date(nowIso).getTime();
      const deltaSec = (t - nowMs) / 1000;

      const mode = p?.mode || "auto";
      const verbose = !!p?.verbose;
      const fmt = p?.absoluteFormat || "auto";
      const joiner = p?.joiner != null ? String(p.joiner) : " · ";

      const sameDay = isSameLocalDay(iso, nowIso);
      const absText = fmtAbsolute(iso, fmt, sameDay);
      const relText = fmtRelative(deltaSec, verbose);

      let showRel = false;
      let showAbs = false;
      if (mode === "relative-only") { showRel = true; showAbs = false; }
      else if (mode === "absolute-only") { showRel = false; showAbs = true; }
      else if (mode === "both") { showRel = !!relText; showAbs = !!absText; }
      else {
        const recent = Math.abs(deltaSec) < 60 * 60 * 24 * 7;
        showRel = !!relText && recent;
        showAbs = !!absText && (!recent || sameDay === false);
        if (!showRel && !showAbs) showAbs = !!absText;
      }

      relEl.textContent = relText;
      relEl.style.display = showRel ? "" : "none";

      absEl.textContent = absText;
      absEl.style.display = showAbs ? "" : "none";

      sepEl.textContent = joiner;
      sepEl.style.display = (showRel && showAbs) ? "" : "none";

      cap.title = new Date(iso).toString();
    }

    apply(params || {});
    root.appendChild(cap);

    return {
      update(next) { apply(next || {}); },
      destroy() { cap.remove(); }
    };
  }
};
