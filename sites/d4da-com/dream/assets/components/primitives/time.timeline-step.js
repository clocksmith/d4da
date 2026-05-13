import { tokens } from "../../ui/tokens.js";

/**
 * TimelineStep
 * @typedef {Object} TimelineStepParams
 * @property {string} title
 * @property {string} [time]            Pre-formatted clock label.
 * @property {string} [timestamp]       ISO; only used when `time` is omitted.
 * @property {string} [note]
 * @property {('done'|'active'|'pending'|'skipped'|'error')} [state]
 * @property {boolean} [isFirst]
 * @property {boolean} [isLast]
 * @property {string} [onAction]
 */

const STATE_FG = {
  done: tokens.color.positive,
  active: tokens.color.accent300,
  pending: tokens.color.fgTertiary,
  skipped: tokens.color.fgTertiary,
  error: tokens.color.danger
};

const STATE_BG = {
  done: tokens.color.positiveBg,
  active: tokens.color.accentBg,
  pending: tokens.color.neutralBg,
  skipped: tokens.color.neutralBg,
  error: tokens.color.dangerBg
};

const STATE_LABEL = {
  done: "done",
  active: "now",
  pending: "soon",
  skipped: "skipped",
  error: "issue"
};

function fmtClock(iso) {
  if (typeof iso !== "string" || !iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  let h = d.getHours();
  const m = d.getMinutes();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  const mm = m < 10 ? "0" + m : String(m);
  return h + ":" + mm + " " + ampm;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const row = doc.createElement("li");
    row.className = "prim-timeline-step";
    row.style.listStyle = "none";
    row.style.display = "grid";
    row.style.gridTemplateColumns = "60px 22px 1fr";
    row.style.columnGap = tokens.space[5] + "px";
    row.style.padding = tokens.space[3] + "px 0";
    row.style.alignItems = "start";
    row.style.color = tokens.color.fgPrimary;
    row.style.fontFamily = tokens.type.fontA;

    const timeEl = doc.createElement("div");
    timeEl.style.fontFamily = tokens.type.fontMono;
    timeEl.style.fontSize = tokens.type.size.xs + "px";
    timeEl.style.lineHeight = String(tokens.type.lineHeight.snug);
    timeEl.style.color = tokens.color.fgTertiary;
    timeEl.style.fontVariantNumeric = "tabular-nums";
    timeEl.style.textAlign = "right";
    timeEl.style.paddingTop = tokens.space[1] + "px";
    row.appendChild(timeEl);

    const rail = doc.createElement("div");
    rail.style.position = "relative";
    rail.style.width = "22px";
    rail.style.minHeight = "22px";
    rail.style.display = "flex";
    rail.style.flexDirection = "column";
    rail.style.alignItems = "center";

    const connectorTop = doc.createElement("span");
    connectorTop.style.width = "2px";
    connectorTop.style.height = tokens.space[4] + "px";
    connectorTop.style.background = tokens.color.borderHairline;
    rail.appendChild(connectorTop);

    const dot = doc.createElement("span");
    dot.style.width = "10px";
    dot.style.height = "10px";
    dot.style.borderRadius = tokens.radius.pill + "px";
    dot.style.flexShrink = "0";
    rail.appendChild(dot);

    const connectorBot = doc.createElement("span");
    connectorBot.style.flex = "1";
    connectorBot.style.width = "2px";
    connectorBot.style.minHeight = tokens.space[7] + "px";
    connectorBot.style.background = tokens.color.borderHairline;
    rail.appendChild(connectorBot);

    row.appendChild(rail);

    const body = doc.createElement("div");
    body.style.display = "grid";
    body.style.gap = tokens.space[1] + "px";
    body.style.minWidth = "0";

    const head = doc.createElement("div");
    head.style.display = "flex";
    head.style.alignItems = "baseline";
    head.style.gap = tokens.space[4] + "px";
    body.appendChild(head);

    const titleEl = doc.createElement("span");
    titleEl.style.fontSize = tokens.type.size.md + "px";
    titleEl.style.fontWeight = String(tokens.type.weight.semibold);
    titleEl.style.lineHeight = String(tokens.type.lineHeight.snug);
    titleEl.style.flex = "1";
    titleEl.style.minWidth = "0";
    titleEl.style.overflow = "hidden";
    titleEl.style.textOverflow = "ellipsis";
    titleEl.style.whiteSpace = "nowrap";
    head.appendChild(titleEl);

    const statePill = doc.createElement("span");
    statePill.style.fontFamily = tokens.type.fontB;
    statePill.style.fontSize = tokens.type.size.xs + "px";
    statePill.style.fontWeight = String(tokens.type.weight.semibold);
    statePill.style.lineHeight = String(tokens.type.lineHeight.tight);
    statePill.style.padding = tokens.space[1] + "px " + tokens.space[4] + "px";
    statePill.style.borderRadius = tokens.radius.pill + "px";
    statePill.style.textTransform = "uppercase";
    statePill.style.letterSpacing = "0.06em";
    statePill.style.flexShrink = "0";
    head.appendChild(statePill);

    const noteEl = doc.createElement("div");
    noteEl.style.fontFamily = tokens.type.fontB;
    noteEl.style.fontSize = tokens.type.size.xs + "px";
    noteEl.style.fontWeight = String(tokens.type.weight.regular);
    noteEl.style.lineHeight = String(tokens.type.lineHeight.normal);
    noteEl.style.color = tokens.color.fgTertiary;
    body.appendChild(noteEl);

    row.appendChild(body);

    function apply(p) {
      const state = Object.prototype.hasOwnProperty.call(STATE_FG, p?.state) ? p.state : "pending";
      const fg = STATE_FG[state];
      const bg = STATE_BG[state];

      timeEl.textContent = String(p?.time || fmtClock(p?.timestamp) || "");

      dot.style.background = fg;
      dot.style.boxShadow = state === "active"
        ? "0 0 0 3px " + tokens.color.surfaceSunken + ", 0 0 0 6px " + bg
        : "0 0 0 3px " + tokens.color.surfaceSunken;

      connectorTop.style.visibility = p?.isFirst ? "hidden" : "visible";
      connectorBot.style.visibility = p?.isLast ? "hidden" : "visible";

      titleEl.textContent = String(p?.title || "—");
      titleEl.title = String(p?.title || "");
      titleEl.style.color = state === "skipped" ? tokens.color.fgTertiary : tokens.color.fgPrimary;
      titleEl.style.textDecoration = state === "skipped" ? "line-through" : "none";

      statePill.textContent = STATE_LABEL[state];
      statePill.style.color = fg;
      statePill.style.background = bg;

      if (p?.note) {
        noteEl.textContent = String(p.note);
        noteEl.style.display = "";
      } else {
        noteEl.textContent = "";
        noteEl.style.display = "none";
      }

      if (p?.onAction) {
        row.dataset.actionId = String(p.onAction);
        row.style.cursor = "pointer";
      } else {
        delete row.dataset.actionId;
        row.style.cursor = "default";
      }
    }

    apply(params || {});
    root.appendChild(row);

    return {
      update(next) { apply(next || {}); },
      destroy() { row.remove(); }
    };
  }
};
