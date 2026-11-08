// Version and baseline timeline. Seeded with real repository events (commit hashes on
// doppler main) and the dated observations in the current selection. Undated rows are
// counted in the summary, not placed on the axis.
import { s } from '../dom.js';
import { chartFrame } from '../a11y/chart-frame.js';
import { linear, band } from './scales.js';
import { mark, axisBottom, reticle } from './marks-svg.js';
import { formatDate, text } from '../format.js';

export const EVENTS = [
  { date: '2026-10-15', lane: 'Doppler baselines', kind: 'withdrawal', shape: 'triangle', tone: 'warn', label: 'Qwen ONNX-OPT baseline ratios withdrawn after the prefill audit; old exports had a slow prefill path.', url: 'https://github.com/clocksmith/doppler/blob/main/docs/model-competition-scoreboard.md' },
  { date: '2026-10-21', lane: 'Doppler kernels', kind: 'regression', shape: 'cross', tone: 'bad', label: 'Tiled F16 matmul k-major layout lands with AMD-only evidence; its per-component shared vec4 stores race on Metal (commit 161e0e12).', url: 'https://github.com/clocksmith/doppler/commit/161e0e12' },
  { date: '2026-10-22', lane: 'Doppler kernels', kind: 'fix', shape: 'circle', tone: 'ok', label: 'Whole vec4 stores fix the Metal corruption; byte-identical on AMD across 11 shapes (commit 49c39730).', url: 'https://github.com/clocksmith/doppler/commit/49c39730' },
];

const MARGIN_WIDE = { top: 12, right: 16, bottom: 44, left: 140 };
const LANE = 40;

export function timelineChart({ id, rows, width = 720, onActivate, onSelect }) {
  const MARGIN = { ...MARGIN_WIDE, left: width < 480 ? 100 : 140 };
  const dated = rows.filter(r => r.clocks.executedAt).map(r => ({ row: r, date: r.clocks.executedAt.slice(0, 10), lane: r.ledger === 'doe-cube' ? 'Doe observations' : r.ledger === 'doppler-scoreboard' ? 'Doppler scoreboard' : 'Doppler lifecycle' }));
  const undated = rows.length - dated.length;
  const lanes = ['Doppler kernels', 'Doppler baselines', 'Doppler scoreboard', 'Doppler lifecycle', 'Doe observations'];
  const dates = [...EVENTS.map(e => e.date), ...dated.map(d => d.date)].sort();
  const height = MARGIN.top + MARGIN.bottom + lanes.length * LANE;
  const summary = `${EVENTS.length} repository events and ${dated.length} dated observations in the current selection; ${undated} rows have no retained execution time and are not placed. Events link to their commits.`;
  return chartFrame({
    id,
    title: 'Versions, baselines and observations over time',
    question: 'When did regressions, fixes and withdrawals happen relative to the measurements?',
    summary,
    onActivate, onSelect,
    render(plot) {
      const t0 = Date.parse(dates[0] ?? '2026-01-01') - 3 * 86400000;
      const t1 = Date.parse(dates[dates.length - 1] ?? '2026-12-31') + 3 * 86400000;
      const x = linear([t0, t1], [MARGIN.left, width - MARGIN.right]);
      x.ticks = () => { const out = []; const step = Math.max(1, Math.round((t1 - t0) / 86400000 / 8)); for (let t = Math.ceil(t0 / 86400000) * 86400000; t <= t1; t += step * 86400000) out.push(t); return out; };
      const y = band(lanes, [MARGIN.top, height - MARGIN.bottom], { padding: 0.2 });
      const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, class: 'bx-svg', preserveAspectRatio: 'xMidYMid meet' });
      for (const lane of lanes) {
        const cy = y.center(lane);
        svg.append(s('line', { class: 'bx-lane', x1: MARGIN.left, x2: width - MARGIN.right, y1: cy, y2: cy }));
        svg.append(s('text', { x: MARGIN.left - 10, y: cy + 4, 'text-anchor': 'end', class: 'bx-row-label', 'aria-hidden': 'true', text: lane }));
      }
      svg.append(axisBottom(x, { y: height - MARGIN.bottom, format: t => new Date(t).toISOString().slice(5, 10) }));
      const marks = [];
      EVENTS.forEach((e, i) => {
        const px = x(Date.parse(e.date)), py = y.center(e.lane);
        const label = `${e.date}: ${e.label}`;
        svg.append(mark({ x: px, y: py, shape: e.shape, tone: e.tone, r: 7, label, id: `event:${i}`, index: marks.length }));
        marks.push({ id: `event:${i}`, x: px, y: py, label, event: e });
      });
      const byKey = new Map();
      for (const d of dated) {
        const key = `${d.lane}|${d.date}`;
        if (!byKey.has(key)) byKey.set(key, { ...d, count: 0, ids: [] });
        byKey.get(key).count++; byKey.get(key).ids.push(d.row.id);
      }
      for (const d of byKey.values()) {
        const px = x(Date.parse(d.date)), py = y.center(d.lane);
        const label = `${d.date}: ${d.count} ${d.lane} observation${d.count === 1 ? '' : 's'}; first ${d.row.subject.modelLabel ?? d.row.subject.implementation} ${text(d.row.workload.id)}.`;
        svg.append(mark({ x: px, y: py, shape: 'ring', tone: 'muted', r: Math.min(4 + Math.log2(d.count) * 1.5, 9), label, id: d.ids[0], index: marks.length }));
        marks.push({ id: d.ids[0], x: px, y: py, label, row: d.row });
      }
      const ret = reticle();
      svg.append(ret);
      plot.append(svg);
      return { svg, marks, reticle: ret };
    },
    table: () => ({
      caption: 'Timeline events and dated observations',
      columns: ['Date', 'Lane', 'Kind', 'Description'],
      rows: [...EVENTS.map(e => [e.date, e.lane, e.kind, e.label]), ...dated.slice(0, 200).map(d => [formatDate(d.date), d.lane, 'observation', `${d.row.subject.modelLabel ?? d.row.subject.implementation} ${text(d.row.workload.id)}`])],
    }),
  });
}
