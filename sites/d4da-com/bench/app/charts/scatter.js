// Implementation versus comparator for one metric. Both axes carry the same unit, the
// diagonal is parity. There is no numeric quality measure in either ledger, so no
// Pareto frontier is drawn; the frame says so instead of inventing one.
import { s } from '../dom.js';
import { chartFrame, emptyState } from '../a11y/chart-frame.js';
import { linear, log10, extent, formatTick } from './scales.js';
import { mark, axisBottom, axisLeft, gridLines, reticle } from './marks-svg.js';
import { formatNumber, formatRatio, validityTone, text } from '../format.js';


export function scatterChart({ id, rows, metric, width = 640, height = 360, bottomPadding = 48, onActivate, onSelect }) {
  const MARGIN = { top: 12, right: 16, bottom: bottomPadding, left: 64 };
  const points = rows.flatMap(row => {
    const m = row.metrics.find(x => x.name === metric.name);
    return m && m.value !== null && m.comparatorValue !== null ? [{ row, m }] : [];
  });
  const names = [...new Set(points.map(p => p.row.subject.implementation))];
  const otherNames = [...new Set(points.map(p => p.row.comparator?.name).filter(Boolean))];
  const friendly = name => ({ doppler: 'Doppler', doe: 'Doe', transformersjs: 'Transformers.js', dawn: 'Dawn' }[name] ?? name);
  const name = names.length === 1 ? friendly(names[0]) : 'Tested runtime';
  const otherName = otherNames.length === 1 ? friendly(otherNames[0]) : 'Other runtime';
  const groups = new Set(points.map(p => p.row.comparability.group));
  const valid = points.filter(p => p.row.comparability.valid === true).length;
  const better = metric.direction === 'higher' ? 'above' : metric.direction === 'lower' ? 'below' : 'away from';
  const summary = points.length
    ? `${points.length} matched pairs for ${metric.label} across ${groups.size} comparability groups; ${valid} valid. Points ${better} the diagonal favor the implementation (${metric.direction ?? 'direction unknown'} is better). Pairs from different groups are plotted together but never ranked against each other.`
    : `No row carries both an implementation and a comparator value for ${metric.label} under the current filters.`;
  return chartFrame({
    id,
    title: `${metric.label} · ${name} vs ${otherName}`,
    question: 'How does each measured pair sit against parity, and which pairs are valid comparisons?',
    summary,
    note: 'No numeric quality measure exists in these ledgers, so no quality axis and no Pareto frontier are drawn. Correctness is categorical and shown per row.',
    onActivate, onSelect,
    render(plot) {
      if (!points.length) return emptyState(plot, 'Nothing to plot: adjust the filters or pick a metric with matched pairs.');
      const values = points.flatMap(p => [p.m.value, p.m.comparatorValue]);
      const ext = extent(values);
      const useLog = ext[0] > 0 && ext[1] / ext[0] > 50;
      const make = (range) => (useLog ? log10([ext[0] / 1.2, ext[1] * 1.2], range) : linear([Math.min(0, ext[0]), ext[1] * 1.08], range));
      const x = make([MARGIN.left, width - MARGIN.right]);
      const y = make([height - MARGIN.bottom, MARGIN.top]);
      const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'bx-svg', preserveAspectRatio: 'xMidYMid meet' });
      svg.append(gridLines(x, y));
      svg.append(s('line', { class: 'bx-parity', x1: x(x.domain[0]), y1: y(x.domain[0]), x2: x(x.domain[1]), y2: y(x.domain[1]) }));
      svg.append(axisBottom(x, { y: height - MARGIN.bottom, label: `${otherName} ${metric.unit ?? ''}`.trim(), format: v => formatTick(v, x.type) }));
      svg.append(axisLeft(y, { x: MARGIN.left, label: `${name} ${metric.unit ?? ''}`.trim(), format: v => formatTick(v, y.type) }));
      const marks = points.map((p, index) => {
        const tone = validityTone(p.row.comparability.valid);
        const px = x(p.m.comparatorValue), py = y(p.m.value);
        const label = `${p.row.subject.modelLabel ?? p.row.subject.implementation}, ${text(p.row.workload.id)}: implementation ${formatNumber(p.m.value)} versus ${text(p.row.comparator?.name)} ${formatNumber(p.m.comparatorValue)} ${metric.unit ?? ''}; ratio ${formatRatio(p.m.ratio)}; ${tone.label}.`;
        svg.append(mark({ x: px, y: py, shape: tone.shape, tone: tone.tone, r: 5.5, label, id: p.row.id, index }));
        return { id: p.row.id, x: px, y: py, label, row: p.row };
      });
      const ret = reticle();
      svg.append(ret);
      plot.append(svg);
      return { svg, marks, reticle: ret };
    },
    table: () => ({
      caption: `${metric.label} pairs`,
      columns: ['Row', 'Group', 'Comparable', 'Implementation', 'Comparator', 'Ratio', 'Samples'],
      rows: points.map(p => [p.row.subject.modelLabel ?? p.row.subject.implementation, p.row.comparability.group, validityTone(p.row.comparability.valid).label, `${formatNumber(p.m.value)} ${metric.unit ?? ''}`, `${formatNumber(p.m.comparatorValue)} ${metric.unit ?? ''}`, formatRatio(p.m.ratio), text(p.m.sampleCount)]),
    }),
  });
}
