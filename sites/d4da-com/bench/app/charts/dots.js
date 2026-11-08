// Latency dots and the gated ECDF. The ledgers retain aggregates (median, p95, means),
// not per-run samples, so the ECDF renders its unavailable state and the dot plot shows
// one dot per observation with its sample count in the label. Four runs are four dots'
// worth of certainty, never a smoothed curve.
import { s } from '../dom.js';
import { chartFrame, emptyState } from '../a11y/chart-frame.js';
import { linear, log10, extent, band, formatTick, jitter } from './scales.js';
import { mark, axisBottom, axisLeft, reticle } from './marks-svg.js';
import { formatNumber, validityTone, text } from '../format.js';

const MARGIN_WIDE = { top: 8, right: 16, bottom: 44, left: 150 };
const LANE = 34;

export function dotsChart({ id, rows, metric, width = 720, onActivate, onSelect }) {
  const MARGIN = { ...MARGIN_WIDE, left: width < 480 ? 96 : 150 };
  const points = rows.flatMap(row => {
    const m = row.metrics.find(x => x.name === metric.name);
    return m && m.value !== null ? [{ row, m }] : [];
  });
  const lanes = [...new Set(points.map(p => p.row.comparability.group))];
  const height = MARGIN.top + MARGIN.bottom + Math.max(lanes.length, 1) * LANE;
  const withSamples = points.filter(p => p.m.sampleCount !== null).length;
  const summary = points.length
    ? `${points.length} observations of ${metric.label} in ${lanes.length} comparability lanes. ${withSamples} carry a sample count; the rest have unknown sample counts. Values in different lanes are not comparable with each other.`
    : `No observation carries ${metric.label} under the current filters.`;
  return chartFrame({
    id,
    title: `${metric.label}: observations by comparability lane`,
    question: 'How are the recorded values spread, and how many runs stand behind each?',
    summary,
    note: 'ECDF unavailable: the ledgers retain aggregates (median, p95, mean), not per-run samples, so no distribution curve is drawn. Uncertainty whiskers appear only where the source recorded bounds.',
    onActivate, onSelect,
    render(plot) {
      if (!points.length) return emptyState(plot, 'Nothing to plot for this metric.');
      const ext = extent(points.map(p => p.m.value));
      const useLog = ext[0] > 0 && ext[1] / ext[0] > 50;
      const x = useLog ? log10([ext[0] / 1.2, ext[1] * 1.2], [MARGIN.left, width - MARGIN.right]) : linear([Math.min(0, ext[0]), ext[1] * 1.08], [MARGIN.left, width - MARGIN.right]);
      const y = band(lanes, [MARGIN.top, height - MARGIN.bottom], { padding: 0.25 });
      const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'bx-svg', preserveAspectRatio: 'xMidYMid meet' });
      svg.append(axisBottom(x, { y: height - MARGIN.bottom, label: `${metric.label} (${metric.unit ?? 'unit unknown'})`, format: v => formatTick(v, x.type) }));
      svg.append(axisLeft(y, { x: MARGIN.left, format: lane => shortLane(lane) }));
      const marks = points.map((p, index) => {
        const tone = validityTone(p.row.comparability.valid);
        const px = x(p.m.value);
        const py = y.center(p.row.comparability.group) + jitter(p.row.id, y.bandwidth * 0.35);
        const bounds = p.m.uncertainty?.bounds;
        if (Array.isArray(bounds) && bounds.length === 2 && p.m.uncertainty.unit !== 'ratio') {
          svg.append(s('line', { class: 'bx-whisker', x1: x(bounds[0]), x2: x(bounds[1]), y1: py, y2: py }));
        }
        const label = `${p.row.subject.modelLabel ?? p.row.subject.implementation}, ${text(p.row.workload.id)}: ${formatNumber(p.m.value)} ${metric.unit ?? ''}; ${p.m.sampleCount === null ? 'sample count unknown' : `${p.m.sampleCount} ${p.m.sampleUnit ?? 'samples'}`}; ${tone.label}.`;
        svg.append(mark({ x: px, y: py, shape: tone.shape, tone: tone.tone, r: 5, label, id: p.row.id, index }));
        return { id: p.row.id, x: px, y: py, label, row: p.row };
      });
      const ret = reticle();
      svg.append(ret);
      plot.append(svg);
      return { svg, marks, reticle: ret };
    },
    table: () => ({
      caption: `${metric.label} observations`,
      columns: ['Row', 'Lane', 'Value', 'Samples', 'Comparable'],
      rows: points.map(p => [p.row.subject.modelLabel ?? p.row.subject.implementation, p.row.comparability.group, `${formatNumber(p.m.value)} ${metric.unit ?? ''}`, p.m.sampleCount === null ? 'unknown' : `${p.m.sampleCount} ${p.m.sampleUnit ?? ''}`, validityTone(p.row.comparability.valid).label]),
    }),
  });
}

function shortLane(lane) {
  const parts = lane.split('|');
  return parts.length > 2 ? `${parts[0]} ${parts[2]}`.slice(0, 22) : lane.slice(0, 22);
}
