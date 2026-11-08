// Paired dumbbells for matched configurations. Only valid comparisons are drawn as
// pairs; rows whose comparability decision is invalid or undecided are listed below
// with the recorded reason, so nothing is ranked that the source did not pair.
import { s, h } from '../dom.js';
import { chartFrame, emptyState, dataTable } from '../a11y/chart-frame.js';
import { linear, log10, extent, band, formatTick } from './scales.js';
import { mark, axisBottom, reticle } from './marks-svg.js';
import { formatNumber, formatRatio, text } from '../format.js';

const MARGIN_WIDE = { top: 8, right: 16, bottom: 44, left: 200 };
const ROW_HEIGHT = 26;

export function dumbbellChart({ id, rows, metric, width = 720, onActivate, onSelect }) {
  const MARGIN = { ...MARGIN_WIDE, left: width < 480 ? 120 : 200 };
  const candidates = rows.flatMap(row => {
    const m = row.metrics.find(x => x.name === metric.name);
    return m && m.value !== null && m.comparatorValue !== null ? [{ row, m }] : [];
  });
  const paired = candidates.filter(c => c.row.comparability.valid === true).sort((a, b) => a.row.comparability.group.localeCompare(b.row.comparability.group) || String(a.row.subject.modelLabel).localeCompare(String(b.row.subject.modelLabel)));
  const excluded = candidates.filter(c => c.row.comparability.valid !== true);
  const height = MARGIN.top + MARGIN.bottom + Math.max(paired.length, 1) * ROW_HEIGHT;
  const summary = paired.length
    ? `${paired.length} valid matched pairs for ${metric.label}. Each line runs from the comparator value (hollow ring) to the implementation value (filled circle). ${excluded.length} rows with both values are listed below instead of drawn because their comparability decision is not valid.`
    : `No valid matched pair for ${metric.label} under the current filters. ${excluded.length} rows have both values but are not valid comparisons.`;
  const labelFor = c => `${c.row.subject.modelLabel ?? c.row.subject.implementation} · ${text(c.row.workload.id)}${c.row.subject.surface ? ` · ${c.row.subject.surface}` : ''}`;
  return chartFrame({
    id,
    title: `${metric.label} · matched tests`,
    question: 'For each valid pair, how far apart are implementation and comparator?',
    summary,
    onActivate, onSelect,
    render(plot) {
      if (!paired.length) {
        emptyState(plot, 'No valid pairs to draw.');
        if (excluded.length) {
          const details = h('details', { class: 'bx-chart-info' }, h('summary', null, `${excluded.length} excluded results`), excludedTable(excluded, metric));
          plot.append(details);
        }
        return { marks: [] };
      }
      const ext = extent(paired.flatMap(c => [c.m.value, c.m.comparatorValue]));
      const useLog = ext[0] > 0 && ext[1] / ext[0] > 50;
      const x = useLog ? log10([ext[0] / 1.2, ext[1] * 1.2], [MARGIN.left, width - MARGIN.right]) : linear([Math.min(0, ext[0]), ext[1] * 1.08], [MARGIN.left, width - MARGIN.right]);
      const y = band(paired.map(c => c.row.id), [MARGIN.top, height - MARGIN.bottom], { padding: 0.3 });
      const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'bx-svg', preserveAspectRatio: 'xMidYMid meet' });
      svg.append(axisBottom(x, { y: height - MARGIN.bottom, label: `${metric.label} (${metric.unit ?? 'unit unknown'}; ${metric.direction ?? 'direction unknown'} is better)`, format: v => formatTick(v, x.type) }));
      const marks = [];
      paired.forEach((c, index) => {
        const cy = y.center(c.row.id);
        const x1 = x(c.m.comparatorValue), x2 = x(c.m.value);
        svg.append(s('text', { x: MARGIN.left - 10, y: cy + 4, 'text-anchor': 'end', class: 'bx-row-label', 'aria-hidden': 'true', text: truncate(labelFor(c), Math.max(12, Math.floor((MARGIN.left - 14) / 6.8))) }));
        svg.append(s('line', { class: 'bx-dumbbell-line', x1, x2, y1: cy, y2: cy }));
        svg.append(mark({ x: x1, y: cy, shape: 'ring', tone: 'muted', r: 5, label: `${text(c.row.comparator?.name)} ${formatNumber(c.m.comparatorValue)} ${metric.unit ?? ''}`, id: `${c.row.id}:comparator`, index: null }));
        const label = `${labelFor(c)}: implementation ${formatNumber(c.m.value)} versus ${text(c.row.comparator?.name)} ${formatNumber(c.m.comparatorValue)} ${metric.unit ?? ''}; ratio ${formatRatio(c.m.ratio)}; ${text(c.m.sampleCount)} samples.`;
        svg.append(mark({ x: x2, y: cy, shape: 'circle', tone: 'ok', r: 5.5, label, id: c.row.id, index }));
        marks.push({ id: c.row.id, x: x2, y: cy, label, row: c.row });
      });
      const ret = reticle();
      svg.append(ret);
      plot.append(svg);
      if (excluded.length) plot.append(h('details', { class: 'bx-chart-info' }, h('summary', null, `${excluded.length} excluded results`), excludedTable(excluded, metric)));
      return { svg, marks, reticle: ret };
    },
    table: () => ({
      caption: `${metric.label} valid pairs`,
      columns: ['Row', 'Group', 'Implementation', 'Comparator', 'Ratio', 'Samples'],
      rows: paired.map(c => [labelFor(c), c.row.comparability.group, `${formatNumber(c.m.value)} ${metric.unit ?? ''}`, `${formatNumber(c.m.comparatorValue)} ${metric.unit ?? ''}`, formatRatio(c.m.ratio), text(c.m.sampleCount)]),
    }),
  });
}

function excludedTable(excluded, metric) {
  const wrap = h('div', { class: 'bx-excluded' }, h('h4', { class: 'bx-subheading' }, `Not drawn as pairs (${excluded.length})`));
  wrap.append(dataTable({
    caption: `Rows with both ${metric.label} values whose comparison is not valid`,
    columns: ['Row', 'Decision', 'Reason', 'Implementation', 'Comparator'],
    rows: excluded.map(c => [c.row.subject.modelLabel ?? c.row.subject.implementation, c.row.comparability.valid === false ? 'not comparable' : 'undecided', c.row.comparability.reason, `${formatNumber(c.m.value)} ${metric.unit ?? ''}`, `${formatNumber(c.m.comparatorValue)} ${metric.unit ?? ''}`]),
  }));
  return wrap;
}

function truncate(str, n) {
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
}
