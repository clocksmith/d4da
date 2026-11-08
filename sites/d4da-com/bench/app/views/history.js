// History: every Doe observation on one canvas. This is the dense view the WebGL2 layer
// exists for. Axes, labels, focus reticle and hit testing stay in SVG and HTML; the
// renderer choice is shown on screen, and the layer can be suspended by the page.
import { h, s, clear, mount } from '../dom.js';
import { loadHistory } from '../data.js';
import { band, log10, extent, jitter, formatTick } from '../charts/scales.js';
import { axisBottom, axisLeft, mark, reticle, moveReticle } from '../charts/marks-svg.js';
import { createMarkRenderer, cssColor } from '../charts/marks-webgl.js';
import { chooseRenderer, detectWebGL2, forcedColorsActive } from '../charts/renderer-choice.js';
import { formatNumber, executionTone, text, plural } from '../format.js';
import { announce } from '../a11y/announce.js';
import { dataTable } from '../a11y/chart-frame.js';

const MARGIN = { top: 16, right: 16, bottom: 90, left: 64 };
const HEIGHT = 480;
const TONE_VARS = { ok: '--bx-ok', bad: '--bx-bad', muted: '--bx-muted', warn: '--bx-warn' };

export const historyController = { renderer: null, suspended: false, choice: null, generation: 0 };

export function renderHistory(container, index, { navigate, query = "" }) {
  const params = new URLSearchParams(query);
  const force = ["svg", "webgl2"].includes(params.get("renderer")) ? params.get("renderer") : null;
  const filters = { family: params.get("family") ?? "", section: params.get("section") ?? "", execution: params.get("execution") ?? "", valid: params.get("valid") ?? "" };
  mount(container, h('h1', { class: 'bx-h1', id: 'view-title' }, 'GPU test history'), h('p', { class: 'bx-muted', role: 'status' }, 'Loading history…'));
  loadHistory().then(history => build(history)).catch(error => mount(container, h('h1', { class: 'bx-h1', id: 'view-title' }, 'History unavailable'), h('p', null, error.message)));

  function build(history) {
    // A re-render tears the previous view down. Its observers may still fire once; the
    // generation token stops a stale closure from touching the shared controller.
    const generation = ++historyController.generation;
    const alive = () => historyController.generation === generation;
    const rows = history.rows;
    const families = Object.keys(history.families);
    const facet = (pick) => [...new Set(rows.map(pick).filter(Boolean))].sort();
    const controls = h('form', { class: 'bx-filters', 'aria-label': 'History filters', onsubmit: e => e.preventDefault() },
      select('Family', 'family', families.map(f => [f, history.families[f]])),
      select('Section', 'section', facet(r => r.section).map(v => [v, v])),
      select('Execution', 'execution', facet(r => r.execution).map(v => [v, v])),
      select('Comparability', 'valid', [['true', 'valid'], ['false', 'not comparable'], ['null', 'undecided']]));
    const status = h('p', { class: 'bx-summary', role: 'status' });
    const rendererNote = h('p', { class: 'bx-renderer-note', role: 'note' });
    const stage = h('div', { class: 'bx-stage' });
    const canvas = h('canvas', { class: 'bx-gl', 'aria-hidden': 'true' });
    const overlay = s('svg', { class: 'bx-overlay', role: 'group', 'aria-roledescription': 'chart', tabindex: 0 });
    const tooltip = h('div', { class: 'bx-tooltip', role: 'status', hidden: true });
    const tableWrap = h('div', { class: 'bx-chart-table', hidden: true });
    const toggle = h('button', { type: 'button', class: 'btn bx-btn-small', 'aria-pressed': 'false', onclick: () => { tableWrap.hidden = !tableWrap.hidden; toggle.setAttribute('aria-pressed', String(!tableWrap.hidden)); toggle.textContent = tableWrap.hidden ? 'Show table (first 500)' : 'Hide table'; if (!tableWrap.hidden && !tableWrap.childElementCount) tableWrap.append(table()); } }, 'Show table (first 500)');
    stage.append(canvas, overlay, tooltip);
    mount(container, 
      h('h1', { class: 'bx-h1', id: 'view-title' }, 'GPU test history'),
      h('details', { class: 'bx-chart-info' }, h('summary', null, 'About this history'), h('p', { class: 'bx-lede' }, `${plural(history.count, 'observation')} across ${families.length} families from the Doe benchmark cube at ${history.repo.slug} ${history.repo.commit?.slice(0, 9) ?? ''}. Position answers "what has been measured where"; values in different families are not comparable. Zero series are qualified; each point keeps its own execution status.`), rendererNote),
      controls, status, stage, toggle, tableWrap);

    let placed = [];
    let active = -1;
    let scales = null;
    const ret = reticle();
    const webgl2 = detectWebGL2();
    let renderer = null;
    const colors = {};

    function refreshColors() { for (const [tone, v] of Object.entries(TONE_VARS)) colors[tone] = cssColor(v); }
    refreshColors();

    function current() {
      return rows.filter(r => (!filters.family || r.family === filters.family) && (!filters.section || r.section === filters.section) && (!filters.execution || r.execution === filters.execution) && (!filters.valid || String(r.valid) === filters.valid));
    }

    function layout() {
      if (!alive()) return;
      const width = Math.max(320, stage.clientWidth || 720);
      const selected = current();
      const usable = selected.filter(r => r.metricUnit === 'ms' && typeof r.metricValue === 'number' && r.metricValue > 0);
      const lanes = filters.family ? [filters.family] : families.filter(f => usable.some(r => r.family === f));
      draw.lanes = lanes;
      const x = band(lanes, [MARGIN.left, width - MARGIN.right], { padding: 0.15 });
      const ext = extent(usable.map(r => r.metricValue)) ?? [0.01, 10];
      const y = log10([ext[0] / 1.5, ext[1] * 1.5], [HEIGHT - MARGIN.bottom, MARGIN.top]);
      scales = { x, y, width };
      placed = usable.map(r => {
        const tone = r.valid === true ? 'ok' : r.valid === false ? 'bad' : 'muted';
        const shape = executionTone(r.execution).shape;
        return { id: r.id, row: r, x: x.center(r.family) + jitter(r.id, x.bandwidth * 0.42), y: y(r.metricValue), shape, tone, label: `${history.families[r.family] ?? r.family}: ${text(r.workload)} ${text(r.implementation)}${r.comparator ? ` vs ${r.comparator}` : ''}, ${text(r.metricName)} ${formatNumber(r.metricValue)} ms, execution ${text(r.execution)}, ${r.valid === true ? 'comparable' : r.valid === false ? 'not comparable' : 'undecided'}${r.executedAt ? `, ${r.executedAt.slice(0, 10)}` : ', undated'}.` };
      });
      const notPlaced = selected.length - usable.length;
      status.textContent = `${plural(selected.length, 'observation')} selected; ${usable.length} placed by millisecond value; ${notPlaced} not placed (no millisecond value). ${selected.filter(r => !r.executedAt).length} undated.`;
      draw();
    }

    function draw() {
      if (!alive()) return;
      const choice = chooseRenderer({ count: placed.length, preferDense: true, webgl2, forcedColors: forcedColorsActive(), contextLost: renderer?.lost ?? false, force });
      historyController.choice = choice;
      rendererNote.textContent = `Renderer: ${choice.renderer.toUpperCase()} — ${choice.reason}.${historyController.suspended ? ' Rendering suspended.' : ''}`;
      const { x, y, width } = scales;
      overlay.setAttribute('viewBox', `0 0 ${width} ${HEIGHT}`);
      overlay.setAttribute('width', width); overlay.setAttribute('height', HEIGHT);
      overlay.setAttribute('aria-label', `History chart, ${placed.length} marks. Arrow keys step through marks; Enter opens the observation.`);
      clear(overlay);
      overlay.append(axisLeft(y, { x: MARGIN.left, label: 'value (ms, log scale)', format: v => formatTick(v, 'log') }));
      overlay.append(axisBottom(x, { y: HEIGHT - MARGIN.bottom, stagger: (draw.lanes ?? []).length > 6, label: 'family (values across families are not comparable)', format: f => shortFamily(history.families[f] ?? f) }));
      canvas.style.width = `${width}px`; canvas.style.height = `${HEIGHT}px`;
      if (choice.renderer === 'webgl2') {
        canvas.hidden = false;
        renderer ??= createMarkRenderer(canvas);
        if (renderer) {
          historyController.renderer = renderer;
          renderer.onContext(() => draw());
          renderer.setMarks(placed.map(m => ({ id: m.id, x: m.x, y: m.y, r: 3.5, shape: m.shape, color: colors[m.tone], selected: false })));
          if (!historyController.suspended) renderer.draw();
        }
      } else {
        canvas.hidden = true;
        const g = s('g', { class: 'bx-marks' });
        placed.forEach((m, index) => g.append(mark({ x: m.x, y: m.y, shape: m.shape, tone: m.tone, r: 3.5, label: m.label, id: m.id, index })));
        overlay.append(g);
      }
      overlay.append(ret);
      if (active >= 0 && active < placed.length) moveReticle(ret, placed[active].x, placed[active].y); else moveReticle(ret, null, null);
    }

    function shortFamily(label) {
      return label.replace(/ native 127-workload catalog/, ' catalog').replace(/ vector\/image\/upload phase (cohorts|experiments)/, ' phases')
        .replace(/ Fawn\/Chrom(e|ium).*$/, ' browser').replace(/Historical native and Gemma64 /, '').replace(/ comparisons$| diagnostics$/, '').replace(/Compiler\/Tint, UMAP and ecosystem\/projection/, 'Compiler').slice(0, 20);
    }

    function nearest(px, py) {
      let best = -1, bestD = 14 * 14;
      for (let i = 0; i < placed.length; i++) { const dx = placed[i].x - px, dy = placed[i].y - py; const d = dx * dx + dy * dy; if (d < bestD) { bestD = d; best = i; } }
      return best;
    }

    function toLocal(event) {
      const rect = overlay.getBoundingClientRect();
      return [(event.clientX - rect.left) * (scales.width / rect.width), (event.clientY - rect.top) * (HEIGHT / rect.height)];
    }

    function setActive(index, { announceIt = true } = {}) {
      if (!placed.length) return;
      active = ((index % placed.length) + placed.length) % placed.length;
      const m = placed[active];
      moveReticle(ret, m.x, m.y);
      renderer?.setSelected(m.id);
      if (renderer && !historyController.suspended && !canvas.hidden) renderer.draw();
      tooltip.hidden = false; tooltip.textContent = m.label;
      tooltip.style.left = `${Math.min(m.x / scales.width * 100, 70)}%`; tooltip.style.top = `${m.y / HEIGHT * 100}%`;
      if (announceIt) announce(m.label);
    }

    function open(index) {
      const m = placed[index];
      if (!m) return;
      if (m.row.latestMeasured) navigate(`#/row/${encodeURIComponent(m.id)}`);
      else announce('History-only observation; it is not the latest measurement of its series, so no detail file exists. Its values are in the table.');
    }

    overlay.addEventListener('pointermove', event => { const [px, py] = toLocal(event); const i = nearest(px, py); if (i >= 0 && i !== active) setActive(i, { announceIt: false }); });
    overlay.addEventListener('click', event => { const [px, py] = toLocal(event); const i = nearest(px, py); if (i >= 0) { setActive(i); open(i); } });
    overlay.addEventListener('keydown', event => {
      if (['ArrowRight', 'ArrowDown'].includes(event.key)) { event.preventDefault(); setActive(active + 1); }
      else if (['ArrowLeft', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setActive(active - 1); }
      else if (event.key === 'PageDown') { event.preventDefault(); setActive(active + 100); }
      else if (event.key === 'PageUp') { event.preventDefault(); setActive(active - 100); }
      else if (event.key === 'Home') { event.preventDefault(); setActive(0); }
      else if (event.key === 'End') { event.preventDefault(); setActive(placed.length - 1); }
      else if (event.key === 'Enter') { event.preventDefault(); open(active); }
    });
    overlay.addEventListener('focus', () => { if (active < 0 && placed.length) setActive(0); });
    controls.addEventListener('change', event => { filters[event.target.name] = event.target.value; active = -1; tooltip.hidden = true; clear(tableWrap); layout(); });
    const observer = new ResizeObserver(() => { if (!alive()) { observer.disconnect(); return; } if (scales && stage.clientWidth && Math.abs(stage.clientWidth - scales.width) > 2) layout(); });
    observer.observe(stage);
    matchMedia('(forced-colors: active)').addEventListener?.('change', () => draw());
    document.addEventListener("bx-theme", () => { if (alive()) { refreshColors(); draw(); } });

    historyController.suspend = () => { historyController.suspended = true; renderer?.suspend(); draw(); };
    historyController.resume = () => { historyController.suspended = false; renderer?.resume(); draw(); };
    historyController.debugPositions = () => (renderer && !canvas.hidden ? renderer.debugPositions() : placed.map(m => ({ id: m.id, x: m.x, y: m.y })));
    historyController.placed = () => placed.map(m => ({ id: m.id, x: m.x, y: m.y }));
    historyController.filter = (patch) => { Object.assign(filters, patch); for (const [k, v] of Object.entries(patch)) { const el = controls.querySelector(`[name="${k}"]`); if (el) el.value = v; } active = -1; layout(); };

    function table() {
      return dataTable({ caption: 'History observations (first 500 of the current selection)', columns: ['Family', 'Workload', 'Implementation', 'Comparator', 'Execution', 'Verdict', 'Metric', 'Value', 'Executed'], rows: placed.slice(0, 500).map(m => [history.families[m.row.family] ?? text(m.row.family), text(m.row.workload), text(m.row.implementation), text(m.row.comparator), text(m.row.execution), text(m.row.verdict), text(m.row.metricName), `${formatNumber(m.row.metricValue)} ${text(m.row.metricUnit)}`, m.row.executedAt ? m.row.executedAt.slice(0, 10) : 'undated']) });
    }

    function select(label, name, options) {
      return h('label', { class: 'bx-field', for: `h-${name}` }, h('span', null, label), h("select", { id: `h-${name}`, name }, h("option", { value: "" }, "All"), options.map(([v, l]) => h("option", { value: v, selected: filters[name] === v }, l))));
    }

    layout();
    announce(status.textContent);
  }
}
