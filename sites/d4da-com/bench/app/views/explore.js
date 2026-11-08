// Explore: filters, the results table, and the chart suite over the filtered rows.
// Every chart and the table read the same filtered list and the same selection.
import { h, clear, mount } from '../dom.js';
import { applyFilters, facets, metricCatalog, deviceLabel } from '../data.js';
import { state, setFilters, setSelected, update, filtersToQuery } from '../state.js';
import { formatMetric, formatRatio, formatDate, validityTone, executionTone, claimTone, text, plural } from '../format.js';
import { statusCell } from '../charts/matrix.js';
import { scatterChart } from '../charts/scatter.js';
import { dumbbellChart } from '../charts/dumbbell.js';
import { dotsChart } from '../charts/dots.js';
import { compatibilityMatrix, statusMatrix } from '../charts/matrix.js';
import { timelineChart } from '../charts/timeline.js';
import { announce } from '../a11y/announce.js';

const PAGE = 40;
const FILTER_LABELS = { ledger: 'Ledger', implementation: 'Implementation', family: 'Family', quantization: 'Quantization', backend: 'Backend', surface: 'Surface', workload: 'Workload', device: 'Device', claim: 'Claim status', execution: 'Execution status', validity: 'Comparability' };

export function renderExplore(container, index, { navigate }) {
  const all = index.rows;
  const allFacets = facets(all);
  const catalog = metricCatalog(all);
  if (!catalog.some(m => m.name === state.metric)) update({ metric: catalog[0]?.name ?? 'decodeTokensPerSec' });
  let shown = PAGE;

  const filterForm = h('form', { class: 'bx-filters', 'aria-label': 'Filters', onsubmit: e => e.preventDefault() });
  const selects = {};
  for (const [key, label] of Object.entries(FILTER_LABELS)) {
    const select = h('select', { id: `f-${key}`, name: key, onchange: e => { setFilters({ [key]: e.target.value }); shown = PAGE; rerender(); } },
      h('option', { value: '' }, `All (${all.length})`),
      allFacets[key].map(([value, count]) => h('option', { value, selected: state.filters[key] === value }, `${value} (${count})`)));
    selects[key] = select;
    filterForm.append(h('label', { class: 'bx-field', for: `f-${key}` }, h('span', null, label), select));
  }
  filterForm.append(
    h('label', { class: 'bx-field', for: 'f-from' }, h('span', null, 'Executed from'), h('input', { type: 'date', id: 'f-from', value: state.filters.from, onchange: e => { setFilters({ from: e.target.value }); rerender(); } })),
    h('label', { class: 'bx-field', for: 'f-to' }, h('span', null, 'Executed to'), h('input', { type: 'date', id: 'f-to', value: state.filters.to, onchange: e => { setFilters({ to: e.target.value }); rerender(); } })),
    h('label', { class: 'bx-field bx-field-wide', for: 'f-q' }, h('span', null, 'Search'), h('input', { type: 'search', id: 'f-q', placeholder: 'model, workload, comparator', value: state.filters.q, oninput: e => { setFilters({ q: e.target.value }); shown = PAGE; rerender(); } })),
    h('label', { class: 'bx-field', for: 'f-metric' }, h('span', null, 'Chart metric'),
      h('select', { id: 'f-metric', onchange: e => { update({ metric: e.target.value }); rerender(); } },
        catalog.map(m => h('option', { value: m.name, selected: m.name === state.metric }, `${m.label} (${m.paired} paired, ${m.rows} rows)`)))),
    h('button', { type: 'button', class: 'btn bx-btn-small', onclick: () => { setFilters(Object.fromEntries(Object.keys(state.filters).map(k => [k, '']))); shown = PAGE; syncControls(); rerender(); } }, 'Clear filters'));

  const summary = h('p', { class: 'bx-summary', role: 'status' });
  const tableWrap = h('div', { class: 'bx-results' });
  const charts = h('div', { class: 'bx-charts' });
  const audit = index.audit;
  const auditStrip = h('div', { class: 'bx-audit', role: 'note' },
    h('span', null, `Doppler: ${audit.dopplerClaimStatus.claimable ?? 0} claimable of ${audit.byLedger['doppler-scoreboard'] ?? 0} rows`),
    h('span', null, `Doe: ${audit.doeSeries.latestQualified} qualified of ${audit.doeSeries.total} series; ${audit.doeSeries.latestMeasured} with a latest measurement`),
    h('span', null, `Links: ${audit.links.public} public receipts`),
    h('a', { href: '#/about' }, 'What these numbers mean'));

  mount(container, 
    h('h1', { class: 'bx-h1', id: 'view-title' }, 'Explore benchmark evidence'),
    h('p', { class: 'bx-lede' }, 'Measured rows from the Doppler scoreboard and the Doe benchmark cube, each with its receipt, its comparability decision and what was not tested. Rows are never ranked across comparability groups.'),
    auditStrip,
    filterForm,
    summary,
    tableWrap,
    h('h2', { class: 'bx-h2' }, 'Charts over the current selection'),
    charts);

  function syncControls() {
    for (const [key, select] of Object.entries(selects)) select.value = state.filters[key];
    filterForm.querySelector('#f-from').value = state.filters.from;
    filterForm.querySelector('#f-to').value = state.filters.to;
    filterForm.querySelector('#f-q').value = state.filters.q;
  }

  function rerender() {
    const rows = applyFilters(all, state.filters);
    const valid = rows.filter(r => r.comparability.valid === true).length;
    const groups = new Set(rows.map(r => r.comparability.group)).size;
    summary.textContent = `${plural(rows.length, 'row')} of ${all.length} · ${valid} valid comparisons · ${groups} comparability groups · ${rows.filter(r => !r.clocks.executedAt).length} without a retained execution time`;
    history.replaceState(null, '', `#/explore?${filtersToQuery()}`);
    renderTable(rows);
    renderCharts(rows);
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
    mount(tableWrap, rows.length ? table : h('p', { class: 'bx-empty', role: 'status' }, 'No rows match these filters. The ledgers hold evidence only for the combinations listed in the filter menus; absence here means not measured, not failed.'), more);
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
    const width = Math.max(320, Math.min(720, available >= 1000 ? Math.floor(available / 2) - 48 : available - 40));
    const onActivate = m => { if (m.row) navigate(`#/row/${encodeURIComponent(m.row.id)}`); else if (m.event?.url) window.open(m.event.url, '_blank', 'noopener'); };
    const onSelect = m => { if (m.row) { setSelected(m.row.id); highlight(m.row.id); } };
    mount(charts, 
      metric ? scatterChart({ id: "chart-scatter", rows, metric, width, height: Math.round(width * 0.62), onActivate, onSelect }) : null,
      metric ? dumbbellChart({ id: "chart-dumbbell", rows, metric, width, onActivate, onSelect }) : null,
      metric ? dotsChart({ id: "chart-dots", rows, metric, width, onActivate, onSelect }) : null,
      compatibilityMatrix({ id: 'chart-compat', rows }),
      statusMatrix({ id: 'chart-status', rows }),
      timelineChart({ id: "chart-timeline", rows, width: Math.max(320, Math.min(1100, available - 40)), onActivate, onSelect }));
  }

  function highlight(id) {
    for (const tr of tableWrap.querySelectorAll('tr.bx-selected')) tr.classList.remove('bx-selected');
    const tr = tableWrap.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
    if (tr) tr.classList.add('bx-selected');
  }

  rerender();
  announce(summary.textContent);
}
