// data.condition-icon: small SVG icon for weather conditions. Hand-drawn
// shapes (not emoji, not external icon font) so they render consistently and
// can be tinted via currentColor. Used by data.forecast-strip and standalone
// in weather/dailybriefing/datastory bundles.
//
// Param shape:
//   { kind: 'sunny'|'clear-night'|'partly-cloudy'|'cloudy'|'rain'|'snow'|
//           'thunder'|'fog'|'wind'|'unknown',
//     size?: number (default 24),
//     accent?: string (CSS color override) }

const SVG_NS = "http://www.w3.org/2000/svg";

const ACCENT_FOR = {
  sunny:         "var(--warn, #f4c86e)",
  "clear-night": "var(--accent, #8aa6e0)",
  "partly-cloudy": "var(--fg-muted, rgba(233, 238, 247, 0.78))",
  cloudy:        "var(--fg-muted, rgba(233, 238, 247, 0.78))",
  rain:          "var(--accent, #8aa6e0)",
  snow:          "var(--fg, #e9eef7)",
  thunder:       "var(--warn, #f4c86e)",
  fog:           "var(--fg-muted, rgba(233, 238, 247, 0.55))",
  wind:          "var(--fg-muted, rgba(233, 238, 247, 0.78))",
  unknown:       "var(--fg-muted, rgba(233, 238, 247, 0.55))"
};

function path(d, attrs = {}) {
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", d);
  for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
  return p;
}
function circle(cx, cy, r, attrs = {}) {
  const c = document.createElementNS(SVG_NS, "circle");
  c.setAttribute("cx", cx); c.setAttribute("cy", cy); c.setAttribute("r", r);
  for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v);
  return c;
}
function line(x1, y1, x2, y2, attrs = {}) {
  const l = document.createElementNS(SVG_NS, "line");
  l.setAttribute("x1", x1); l.setAttribute("y1", y1);
  l.setAttribute("x2", x2); l.setAttribute("y2", y2);
  for (const [k, v] of Object.entries(attrs)) l.setAttribute(k, v);
  return l;
}

const CLOUD_PATH = "M6 16 Q4 16 4 13 Q4 10 7 10 Q7 7 11 7 Q15 7 16 10 Q19 10 19 13 Q19 16 17 16 Z";

function buildIcon(kind) {
  const g = document.createElementNS(SVG_NS, "g");
  const stroke = "currentColor";
  const fill = "currentColor";

  switch (kind) {
    case "sunny": {
      g.appendChild(circle(12, 12, 4, { fill, "fill-opacity": "0.18", stroke, "stroke-width": 1.5 }));
      const rays = [
        [12, 2, 12, 5], [12, 19, 12, 22], [2, 12, 5, 12], [19, 12, 22, 12],
        [4.6, 4.6, 6.7, 6.7], [17.3, 17.3, 19.4, 19.4],
        [4.6, 19.4, 6.7, 17.3], [17.3, 6.7, 19.4, 4.6]
      ];
      for (const [x1, y1, x2, y2] of rays) {
        g.appendChild(line(x1, y1, x2, y2, { stroke, "stroke-width": 1.5, "stroke-linecap": "round" }));
      }
      break;
    }
    case "clear-night": {
      g.appendChild(path(
        "M19 14 A8 8 0 1 1 11 5 A6 6 0 0 0 19 14 Z",
        { fill, "fill-opacity": "0.20", stroke, "stroke-width": 1.5, "stroke-linejoin": "round" }
      ));
      g.appendChild(circle(16, 8, 0.7, { fill }));
      g.appendChild(circle(20, 12, 0.5, { fill }));
      break;
    }
    case "partly-cloudy": {
      g.appendChild(circle(8, 9, 3, { fill, "fill-opacity": "0.20", stroke, "stroke-width": 1.5 }));
      g.appendChild(line(8, 3, 8, 5, { stroke, "stroke-width": 1.5, "stroke-linecap": "round" }));
      g.appendChild(line(2, 9, 4, 9, { stroke, "stroke-width": 1.5, "stroke-linecap": "round" }));
      g.appendChild(path(CLOUD_PATH, { fill, "fill-opacity": "0.18", stroke, "stroke-width": 1.5, "stroke-linejoin": "round", transform: "translate(2 4)" }));
      break;
    }
    case "cloudy": {
      g.appendChild(path(CLOUD_PATH, { fill, "fill-opacity": "0.22", stroke, "stroke-width": 1.5, "stroke-linejoin": "round" }));
      g.appendChild(path(CLOUD_PATH, { fill: "none", stroke, "stroke-width": 1.5, "stroke-linejoin": "round", transform: "translate(-2 2) scale(0.8)" }));
      break;
    }
    case "rain": {
      g.appendChild(path(CLOUD_PATH, { fill, "fill-opacity": "0.18", stroke, "stroke-width": 1.5, "stroke-linejoin": "round" }));
      const drops = [[8, 18, 7, 21], [12, 18, 11, 21], [16, 18, 15, 21]];
      for (const [x1, y1, x2, y2] of drops) {
        g.appendChild(line(x1, y1, x2, y2, { stroke, "stroke-width": 1.6, "stroke-linecap": "round" }));
      }
      break;
    }
    case "snow": {
      g.appendChild(path(CLOUD_PATH, { fill, "fill-opacity": "0.18", stroke, "stroke-width": 1.5, "stroke-linejoin": "round" }));
      for (const [cx, cy] of [[8, 19], [12, 20], [16, 19]]) {
        g.appendChild(circle(cx, cy, 0.9, { fill }));
      }
      break;
    }
    case "thunder": {
      g.appendChild(path(CLOUD_PATH, { fill, "fill-opacity": "0.18", stroke, "stroke-width": 1.5, "stroke-linejoin": "round" }));
      g.appendChild(path("M11 17 L13.5 17 L11.5 21 L14 21 L11 22.5", { fill: "none", stroke, "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      break;
    }
    case "fog": {
      for (const [y, len] of [[9, 18], [13, 16], [17, 14]]) {
        g.appendChild(line((24 - len) / 2, y, (24 + len) / 2, y, { stroke, "stroke-width": 1.6, "stroke-linecap": "round" }));
      }
      break;
    }
    case "wind": {
      g.appendChild(path("M3 9 L13 9 Q16 9 16 6 Q16 4 14 4", { fill: "none", stroke, "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      g.appendChild(path("M3 14 L17 14 Q20 14 20 12", { fill: "none", stroke, "stroke-width": 1.5, "stroke-linecap": "round" }));
      g.appendChild(path("M3 19 L11 19 Q14 19 14 21", { fill: "none", stroke, "stroke-width": 1.5, "stroke-linecap": "round" }));
      break;
    }
    case "unknown":
    default: {
      g.appendChild(circle(12, 12, 9, { fill: "none", stroke, "stroke-width": 1.5, "stroke-dasharray": "3 3" }));
      g.appendChild(path("M9 11 Q9 7 12 7 Q15 7 15 10 Q15 12 12 13 L12 15", { fill: "none", stroke, "stroke-width": 1.5, "stroke-linecap": "round" }));
      g.appendChild(circle(12, 18, 0.9, { fill }));
      break;
    }
  }
  return g;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "prim-condition-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.style.display = "inline-block";
    svg.style.flexShrink = "0";

    let group = null;

    function render(p) {
      const kind = String(p?.kind || "unknown");
      const size = Number.isFinite(Number(p?.size)) ? Math.max(12, Number(p.size)) : 24;
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
      svg.style.color = p?.accent || ACCENT_FOR[kind] || ACCENT_FOR.unknown;
      if (group) svg.removeChild(group);
      group = buildIcon(kind);
      svg.appendChild(group);
    }

    render(params || {});
    root.appendChild(svg);

    return {
      update(next) { render(next || {}); },
      destroy() { svg.remove(); }
    };
  }
};
