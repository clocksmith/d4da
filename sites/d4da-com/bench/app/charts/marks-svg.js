// SVG marks: shapes encode status, every mark is a focusable graphics symbol, and
// positions come from the shared scales. Used directly for small views and as the
// fallback layer behind the WebGL2 renderer.
import { s } from '../dom.js';

export const SHAPES = ['circle', 'ring', 'square', 'triangle', 'diamond', 'cross'];

export function symbolPath(shape, r) {
  switch (shape) {
    case 'square': return `M${-r},${-r}h${2 * r}v${2 * r}h${-2 * r}z`;
    case 'triangle': return `M0,${-r * 1.15}L${r * 1.1},${r * 0.85}L${-r * 1.1},${r * 0.85}z`;
    case 'diamond': return `M0,${-r * 1.2}L${r * 1.2},0L0,${r * 1.2}L${-r * 1.2},0z`;
    case 'cross': return `M${-r},${-r}L${r},${r}M${-r},${r}L${r},${-r}`;
    case 'ring': case 'circle': default: return `M${-r},0a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
  }
}

export function mark({ x, y, shape = 'circle', tone = 'fg', r = 5, label, id, index }) {
  const hollow = shape === 'ring' || shape === 'cross';
  const g = s('g', {
    class: `bx-mark bx-tone-${tone}${hollow ? ' bx-mark-hollow' : ''}`, transform: `translate(${x.toFixed(1)},${y.toFixed(1)})`,
    role: 'graphics-symbol', tabindex: -1, 'aria-label': label, 'data-id': id, 'data-index': index,
  });
  // A larger invisible hit area keeps touch targets usable without enlarging the glyph.
  g.append(s('circle', { r: Math.max(r * 2.4, 12), class: 'bx-mark-hit' }));
  g.append(s('path', { d: symbolPath(shape, r), class: 'bx-mark-glyph' }));
  return g;
}

export function axisBottom(scale, { y, label, format, stagger = false }) {
  const g = s('g', { class: 'bx-axis bx-axis-x', transform: `translate(0,${y})`, 'aria-hidden': 'true' });
  g.append(s('line', { x1: scale.range[0], x2: scale.range[1], y1: 0, y2: 0 }));
  const ticks = scale.type === 'band' ? scale.domain : scale.ticks();
  ticks.forEach((t, i) => {
    const x = scale.type === 'band' ? scale.center(t) : scale(t);
    if (x === null) return;
    // Crowded band axes alternate label rows instead of overlapping.
    const row = stagger && i % 2 ? 34 : 20;
    g.append(s('line', { x1: x, x2: x, y1: 0, y2: stagger && i % 2 ? 20 : 6 }));
    g.append(s('text', { x, y: row, 'text-anchor': 'middle', text: format ? format(t) : String(t) }));
  });
  if (label) g.append(s('text', { x: (scale.range[0] + scale.range[1]) / 2, y: stagger ? 54 : 40, 'text-anchor': 'middle', class: 'bx-axis-label', text: label }));
  return g;
}

export function axisLeft(scale, { x, label, format }) {
  const g = s('g', { class: 'bx-axis bx-axis-y', transform: `translate(${x},0)`, 'aria-hidden': 'true' });
  g.append(s('line', { x1: 0, x2: 0, y1: scale.range[0], y2: scale.range[1] }));
  const ticks = scale.type === 'band' ? scale.domain : scale.ticks();
  for (const t of ticks) {
    const y = scale.type === 'band' ? scale.center(t) : scale(t);
    if (y === null) continue;
    g.append(s('line', { x1: -6, x2: 0, y1: y, y2: y }));
    g.append(s('text', { x: -9, y: y + 4, 'text-anchor': 'end', text: format ? format(t) : String(t) }));
  }
  if (label) g.append(s('text', { transform: `translate(${-52},${(scale.range[0] + scale.range[1]) / 2}) rotate(-90)`, 'text-anchor': 'middle', class: 'bx-axis-label', text: label }));
  return g;
}

export function gridLines(xScale, yScale) {
  const g = s('g', { class: 'bx-grid', 'aria-hidden': 'true' });
  if (xScale.type !== 'band') for (const t of xScale.ticks()) g.append(s('line', { x1: xScale(t), x2: xScale(t), y1: yScale.range[0], y2: yScale.range[1] }));
  if (yScale.type !== 'band') for (const t of yScale.ticks()) g.append(s('line', { x1: xScale.range[0], x2: xScale.range[1], y1: yScale(t), y2: yScale(t) }));
  return g;
}

export function reticle() {
  const g = s('g', { class: 'bx-reticle', 'aria-hidden': 'true', visibility: 'hidden' });
  g.append(s('circle', { r: 11 }));
  g.append(s('circle', { r: 2 }));
  return g;
}

export function moveReticle(node, x, y) {
  if (x === null || y === null) { node.setAttribute('visibility', 'hidden'); return; }
  node.setAttribute('visibility', 'visible');
  node.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
}
