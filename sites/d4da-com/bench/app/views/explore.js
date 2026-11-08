// Explore: filters, the results table, and the chart suite over the filtered rows.
// Every chart and the table read the same filtered list and the same selection.
import { h, s, clear, mount } from '../dom.js';
import { applyFilters, facets, metricCatalog, deviceLabel } from '../data.js';
import { state, setFilters, setSelected, update, filtersToQuery } from '../state.js';
import { metricLabel, formatMetric, formatRatio, formatDate, validityTone, executionTone, claimTone, text, plural } from '../format.js';
import { statusCell } from '../charts/matrix.js';
import { scatterChart } from '../charts/scatter.js';
import { dumbbellChart } from '../charts/dumbbell.js';
import { dotsChart } from '../charts/dots.js';
import { compatibilityMatrix, statusMatrix } from '../charts/matrix.js';
import { timelineChart } from '../charts/timeline.js';
import { announce } from '../a11y/announce.js';

const PAGE = 40;
const FILTER_LABELS = { ledger: 'Tests', implementation: 'Implementation', family: 'Family', quantization: 'Quantization', backend: 'Backend', surface: 'Surface', workload: 'Workload', device: 'Device', claim: 'Claim status', execution: 'Execution status', validity: 'Comparability' };

export function renderExplore(container, index, { navigate }) {
  const all = index.rows;
  const allFacets = facets(all);
  const catalog = metricCatalog(all).map(m => ({ ...m, label: metricLabel(m) }));
  if (!catalog.some(m => m.name === state.metric)) update({ metric: catalog[0]?.name ?? 'decodeTokensPerSec' });
  let shown = PAGE;

  const quickFilters = h('div', { class: 'bx-quick-filters' });
  const moreFilters = h('details', { class: 'bx-more-filters' }, h('summary', null, 'Filters'));
  const filterForm = h('form', { class: 'bx-filters', 'aria-label': 'Filters', onsubmit: e => e.preventDefault() });
  const selects = {};
  for (const [key, label] of Object.entries(FILTER_LABELS)) {
    const select = h('select', { id: `f-${key}`, name: key, onchange: e => { setFilters({ [key]: e.target.value }); shown = PAGE; rerender(); } },
      h('option', { value: '' }, 'All'),
      allFacets[key].map(([value, count]) => h('option', { value, selected: state.filters[key] === value }, `${({ 'doppler-scoreboard': 'AI models · Doppler', 'doe-cube': 'GPU runtime · Doe', 'doppler-flash-next-report': 'Flash-Next checks' })[value] ?? value} (${count})`)));
    selects[key] = select;
    (key === 'ledger' ? quickFilters : filterForm).append(h('label', { class: 'bx-field', for: `f-${key}` }, h('span', null, label), select));
  }
  filterForm.append(
    h('label', { class: 'bx-field', for: 'f-from' }, h('span', null, 'Executed from'), h('input', { type: 'date', id: 'f-from', value: state.filters.from, onchange: e => { setFilters({ from: e.target.value }); rerender(); } })),
    h('label', { class: 'bx-field', for: 'f-to' }, h('span', null, 'Executed to'), h('input', { type: 'date', id: 'f-to', value: state.filters.to, onchange: e => { setFilters({ to: e.target.value }); rerender(); } })),
    h('label', { class: 'bx-field', for: 'f-metric' }, h('span', null, 'Measure'),
      h('select', { id: 'f-metric', onchange: e => { update({ metric: e.target.value }); rerender(); } },
        catalog.map(m => h('option', { value: m.name, selected: m.name === state.metric }, `${m.label}${m.unit ? ` · ${m.unit}` : ''}`)))),
    h('button', { type: 'button', class: 'btn bx-btn-small', onclick: () => { setFilters(Object.fromEntries(Object.keys(state.filters).map(k => [k, '']))); shown = PAGE; syncControls(); rerender(); } }, 'Clear filters'));

  quickFilters.append(filterForm.querySelector('[for="f-metric"]'));
  filterForm.prepend(h('label', { class: 'bx-field bx-field-wide', for: 'f-q' }, h('span', null, 'Search'), h('input', { type: 'search', id: 'f-q', placeholder: 'model, workload, comparator', value: state.filters.q, oninput: e => { setFilters({ q: e.target.value }); shown = PAGE; rerender(); } })));
  moreFilters.append(filterForm);

  const summary = h('p', { class: 'bx-summary', role: 'status' });
  const tableWrap = h('div', { class: 'bx-results' });
  const charts = h('div', { class: 'bx-charts' });
  const results = h('details', { class: 'bx-result-details' }, h('summary', null, 'Results'), tableWrap);
  const chartTypes = [
    ['scatter', 'Scatter'], ['dumbbell', 'Dumbbell'], ['dots', 'Dots'],
    ['compat', 'Heatmap'], ['status', 'Status'], ['timeline', 'Timeline'],
  ];
  const chartPicker = h('div', { class: 'bx-chart-picker', role: 'group', 'aria-label': 'Chart type' });
  const chartButtons = new Map(chartTypes.map(([key, label]) => {
    const button = h('button', { type: 'button', class: 'bx-chart-choice', 'data-chart': key,
      title: label, 'aria-label': label, 'aria-pressed': String(state.chart === key), 'aria-controls': `chart-${key}`,
      onclick: () => { update({ chart: key }); showChart(); } }, chartIcon(key), h('span', null, label));
    chartPicker.append(button);
    return [key, button];
  }));

  const tools = h('details', { class: 'bx-canvas-tools' }, h('summary', { 'aria-label': 'Chart controls', title: 'Chart controls' }, '•••'));
  const action = (label, run) => h('button', { type: 'button', onclick: () => { tools.open = false; run(); } }, label);
  tools.append(h('div', { class: 'bx-canvas-menu' },
    action('Chart data', () => { charts.querySelector('.bx-chart:not([hidden]) .bx-chart-header button')?.click(); charts.querySelector('.bx-chart:not([hidden]) .bx-data-close')?.focus(); }),
    action('About this chart', () => { const info = charts.querySelector('.bx-chart:not([hidden]) .card-body > .bx-chart-info'); if (info) { info.open = true; info.querySelector('summary')?.focus(); } }),
    moreFilters, results));
  quickFilters.append(tools);
  const workbench = h('div', { class: 'bx-workbench' },
    h('h1', { class: 'bx-visually-hidden', id: 'view-title' }, 'Performance'),
    charts, quickFilters, summary, chartPicker);
  mount(container, workbench);
  workbench.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const details = event.target.closest('details[open]');
    if (details) { details.open = false; tools.open = false; tools.querySelector('summary')?.focus(); }
    const data = charts.querySelector('.bx-chart:not([hidden]) .bx-chart-table:not([hidden])');
    if (data) { charts.querySelector('.bx-chart:not([hidden]) .bx-chart-header button')?.click(); tools.querySelector('summary')?.focus(); }
  });

  function showChart() {
    const rows = applyFilters(all, state.filters);
    const metric = catalog.find(m => m.name === state.metric);
    const count = rows.filter(r => r.metrics.some(m => m.name === state.metric && m.value !== null)).length;
    summary.textContent = ['scatter', 'dumbbell', 'dots'].includes(state.chart)
      ? `${count.toLocaleString()} measurements${metric?.direction ? ` · ${metric.direction === 'higher' ? 'Higher' : 'Lower'} is better` : ''}`
      : `${rows.length.toLocaleString()} test results`;
    for (const [key, button] of chartButtons) {
      const active = key === state.chart;
      button.setAttribute('aria-pressed', String(active));
      const panel = charts.querySelector(`#chart-${key}`);
      if (panel) panel.hidden = !active;
    }
    history.replaceState(null, '', `#/explore?${filtersToQuery()}`);
  }

  function syncControls() {
    for (const [key, select] of Object.entries(selects)) select.value = state.filters[key];
    filterForm.querySelector('#f-from').value = state.filters.from;
    filterForm.querySelector('#f-to').value = state.filters.to;
    filterForm.querySelector('#f-q').value = state.filters.q;
  }

  function rerender() {
    const rows = applyFilters(all, state.filters);
    const availableMetrics = metricCatalog(rows).map(m => ({ ...m, label: metricLabel(m) }));
    const metricSelect = quickFilters.querySelector('#f-metric');
    if (availableMetrics.length && !availableMetrics.some(m => m.name === state.metric)) update({ metric: ['decodeTokensPerSec', 'complete', 'cold_first_job_ms', 'compileNs'].find(name => availableMetrics.some(m => m.name === name)) ?? availableMetrics[0].name });
    mount(metricSelect, availableMetrics.map(m => h('option', { value: m.name, selected: m.name === state.metric }, `${m.label}${m.unit ? ` · ${m.unit}` : ''}`)));
    results.querySelector('summary').textContent = `Results (${rows.length.toLocaleString()})`;
    moreFilters.querySelector('summary').textContent = `Filters${Object.entries(state.filters).some(([key, value]) => !['ledger', 'q'].includes(key) && value) ? ' · active' : ''}`;
    history.replaceState(null, '', `#/explore?${filtersToQuery()}`);
    renderTable(rows);
    renderCharts(rows);
    showChart();
  }

  function renderTable(rows) {
    const metric = catalog.find(m => m.name === state.metric);
    const slice = rows.slice(0, shown);
    const table = h('table', { class: 'bx-table bx-table-rows' },
      h('caption', { class: 'bx-visually-hidden' }, 'Benchmark evidence rows'),
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, 'Comparable'), h('th', { scope: 'col' }, 'Subject'), h('th', { scope: 'col' }, 'Workload'), h('th', { scope: 'col' }, 'Device'),
        h('th', { scope: 'col' }, metric ? metric.label : 'Metric'), h('th', { scope: 'col' }, 'Key measurements'), h('th', { scope: 'col' }, 'Status'), h('th', { scope: 'col' }, 'Executed'), h('th', { scope: 'col' }, 'Evidence'))),
      h('tbody', null, slice.map(row => rowElement(row, metric))));
    const more = rows.length > shown ? h('button', { type: 'button', class: 'btn bx-btn-small bx-more', onclick: () => { shown += PAGE; renderTable(rows); } }, `Show ${Math.min(PAGE, rows.length - shown)} more (${rows.length - shown} remaining)`) : null;
    mount(tableWrap, rows.length ? table : h('p', { class: 'bx-empty', role: 'status' }, 'No results match these filters.'), more);
  }

  function rowElement(row, metric) {
    const validity = validityTone(row.comparability.valid);
    const m = metric ? row.metrics.find(x => x.name === metric.name) : null;
    const keyMetrics = row.metrics.filter(x => !metric || x.name !== metric.name).slice(0, 3);
    const tr = h('tr', { class: row.id === state.selectedId ? 'bx-selected' : null, dataset: { id: row.id } },
      h('td', { 'data-label': 'Comparable' }, statusCell(validity.label, validity), h('span', { class: 'bx-reason' }, row.comparability.reason)),
      h('th', { scope: 'row', 'data-label': 'Subject' },
        h('a', { href: `#/row/${encodeURIComponent(row.id)}`, class: 'bx-row-link' }, row.subject.modelLabel ?? row.subject.implementation),
        h('div', { class: 'bx-muted bx-mono bx-small' }, [row.subject.implementation, row.subject.quantization, row.subject.surface].filter(Boolean).join(' · ')),
        row.comparator ? h('div', { class: 'bx-small' }, `vs ${row.comparator.name}${row.comparator.model ? ` (${row.comparator.model}${row.comparator.dtype ? `, ${row.comparator.dtype}` : ''})` : ''}`) : h('div', { class: 'bx-small bx-muted' }, 'no comparator')),
      h('td', { 'data-label': 'Workload' }, h('span', { class: 'bx-mono' }, text(row.workload.id)), h('div', { class: 'bx-small bx-muted' }, [row.workload.mode, row.workload.backend].filter(Boolean).join(' · '))),
      h('td', { 'data-label': 'Device' }, deviceLabel(row)),
      h('td', { 'data-label': metric ? metric.label : 'Metric', class: 'bx-num' }, m ? h('span', null, formatMetric(m), m.comparatorValue !== null ? h('div', { class: 'bx-small bx-muted' }, `vs ${formatMetric({ ...m, value: m.comparatorValue })} · ${formatRatio(m.ratio)}`) : null, h('div', { class: 'bx-small bx-muted' }, m.sampleCount === null ? 'samples unknown' : `n=${m.sampleCount}`)) : h('span', { class: 'bx-muted' }, 'not measured')),
      h('td', { 'data-label': 'Key measurements' }, keyMetrics.length ? h('ul', { class: 'bx-metric-list' }, keyMetrics.map(k => h('li', null, h('span', { class: 'bx-small bx-muted' }, `${k.label} `), h('span', { class: 'bx-num' }, formatMetric(k))))) : h('span', { class: 'bx-muted' }, 'none')),
      h('td', { 'data-label': 'Status' },
        row.status.claim ? statusCell(row.status.claim, claimTone(row.status.claim)) : null,
        row.status.execution ? statusCell(row.status.execution, executionTone(row.status.execution)) : null,
        row.status.qualification ? h('div', { class: 'bx-small bx-muted' }, row.status.qualification) : null,
        h('div', { class: 'bx-small' }, `correctness: ${text(row.status.correctness.status)}`)),
      h('td', { 'data-label': 'Executed', class: 'bx-mono' }, formatDate(row.clocks.executedAt)),
      h('td', { 'data-label': 'Evidence', class: 'bx-num' }, `${row.counts.publicLinks}/${row.counts.evidence} public`, h('div', { class: 'bx-small bx-muted' }, `${row.counts.untested} untested, ${row.counts.limitations} limits`)));
    tr.addEventListener('click', event => { if (!event.target.closest('a')) navigate(`#/row/${encodeURIComponent(row.id)}`); });
    return tr;
  }

  function renderCharts(rows) {
    const metric = catalog.find(m => m.name === state.metric) ?? catalog[0];
    const available = charts.clientWidth || container.clientWidth || 720;
    const width = Math.max(260, available);
    const height = Math.max(240, charts.clientHeight - Math.min(90, Math.max(72, innerHeight * 0.1)));
    const onActivate = m => { if (m.row) navigate(`#/row/${encodeURIComponent(m.row.id)}`); else if (m.event?.url) window.open(m.event.url, '_blank', 'noopener'); };
    const onSelect = m => { if (m.row) { setSelected(m.row.id); highlight(m.row.id); } };
    mount(charts, 
      metric ? scatterChart({ id: "chart-scatter", rows, metric, width, height, bottomPadding: 112, onActivate, onSelect }) : null,
      metric ? dumbbellChart({ id: "chart-dumbbell", rows, metric, width, onActivate, onSelect }) : null,
      metric ? dotsChart({ id: "chart-dots", rows, metric, width, onActivate, onSelect }) : null,
      compatibilityMatrix({ id: 'chart-compat', rows }),
      statusMatrix({ id: 'chart-status', rows }),
      timelineChart({ id: "chart-timeline", rows, width, onActivate, onSelect }));
    for (const key of ['scatter', 'dumbbell', 'dots']) {
      charts.querySelector(`#chart-${key} .bx-plot`).before(h('div', { class: 'bx-chart-legend' },
        statusCell('Matched tests', validityTone(true)), statusCell('Not comparable', validityTone(false)), statusCell('Not established', validityTone(null))));
    }
  }

  function highlight(id) {
    for (const tr of tableWrap.querySelectorAll('tr.bx-selected')) tr.classList.remove('bx-selected');
    const tr = tableWrap.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
    if (tr) tr.classList.add('bx-selected');
  }

  rerender();
  let chartSize = `${charts.clientWidth}:${charts.clientHeight}`;
  const observer = new ResizeObserver(() => {
    if (!charts.isConnected) { observer.disconnect(); return; }
    const size = `${charts.clientWidth}:${charts.clientHeight}`;
    if (charts.clientWidth && size !== chartSize) { chartSize = size; renderCharts(applyFilters(all, state.filters)); showChart(); }
  });
  observer.observe(charts);
  announce(summary.textContent);
}

function chartIcon(kind) {
  const icon = s('svg', { viewBox: '0 0 32 22', width: 32, height: 22, 'aria-hidden': 'true', focusable: 'false' });
  if (kind === 'scatter') {
    icon.append(s('path', { d: 'M3 19L29 3', class: 'bx-icon-line' }));
    for (const [cx, cy] of [[7, 12], [14, 14], [21, 6], [27, 10]]) icon.append(s('circle', { cx, cy, r: 2 }));
  } else if (kind === 'dumbbell') {
    for (const [x1, x2, y] of [[5, 20, 5], [11, 27, 11], [7, 24, 17]]) {
      icon.append(s('path', { d: `M${x1} ${y}H${x2}`, class: 'bx-icon-line' }), s('circle', { cx: x1, cy: y, r: 2, class: 'bx-icon-line' }), s('circle', { cx: x2, cy: y, r: 2 }));
    }
  } else if (kind === 'dots') {
    for (const [cx, cy] of [[6, 6], [13, 6], [25, 6], [11, 15], [19, 15], [28, 15]]) icon.append(s('circle', { cx, cy, r: 2 }));
  } else if (kind === 'compat') {
    for (let x = 0; x < 4; x++) for (let y = 0; y < 3; y++) icon.append(s('rect', { x: 3 + x * 7, y: 2 + y * 7, width: 5, height: 5, opacity: (x + y) % 3 ? 1 : 0.25 }));
  } else if (kind === 'status') {
    for (const [y, width] of [[3, 25], [10, 17], [17, 10]]) icon.append(s('rect', { x: 3, y, width, height: 4 }));
  } else {
    icon.append(s('path', { d: 'M2 11H30', class: 'bx-icon-line' }));
    for (const [cx, cy] of [[7, 6], [17, 15], [26, 6]]) icon.append(s('path', { d: `M${cx} 11V${cy}`, class: 'bx-icon-line' }), s('circle', { cx, cy, r: 2 }));
  }
  return icon;
}
