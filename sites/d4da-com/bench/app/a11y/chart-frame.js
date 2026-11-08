// Every chart lives in a frame that gives it: a heading, a plain-text summary, a toggle
// to the same data as an HTML table, keyboard stepping through marks with a reticle,
// and a live region that announces the focused mark. The frame owns the roving focus;
// charts supply marks (id, x, y, label, row) and a table projection.
import { h, clear, mount } from '../dom.js';
import { moveReticle } from '../charts/marks-svg.js';
import { announce } from './announce.js';

export function chartFrame({ id, title, question, summary, render, table, onActivate, onSelect, note }) {
  const titleId = `${id}-title`;
  const summaryId = `${id}-summary`;
  const plot = h('div', { class: 'bx-plot' });
  const tableWrap = h('div', { class: 'bx-chart-table', hidden: true });
  const toggle = h('button', { class: 'btn bx-btn-small', type: 'button', 'aria-pressed': 'false', 'aria-controls': `${id}-table` }, 'Data');
  const frame = h('section', { class: 'bx-chart card', 'aria-labelledby': titleId, 'aria-describedby': summaryId, id },
    h('div', { class: 'card-header bx-chart-header' },
      h('h3', { id: titleId, class: 'bx-chart-title' }, title), toggle),
    h('div', { class: 'card-body' },
      plot,
      tableWrap,
      h('details', { class: 'bx-chart-info' }, h('summary', { 'aria-label': 'About this chart' }, 'Info'),
        question ? h('p', { class: 'bx-chart-question' }, question) : null,
        h('p', { id: summaryId, class: 'bx-chart-summary' }, summary),
        note ? h('p', { class: 'bx-chart-note' }, note) : null)));
  tableWrap.id = `${id}-table`;

  const result = render(plot) || {};
  const marks = result.marks || [];
  const svg = result.svg || plot.querySelector('svg');
  const reticleNode = result.reticle || null;
  let active = -1;

  function focusIndex(index, { announceIt = true } = {}) {
    if (!marks.length) return;
    active = ((index % marks.length) + marks.length) % marks.length;
    const m = marks[active];
    for (const node of plot.querySelectorAll('.bx-mark[tabindex="0"]')) node.setAttribute('tabindex', '-1');
    const node = plot.querySelector(`.bx-mark[data-index="${active}"]`);
    if (node) { node.setAttribute('tabindex', '0'); node.focus({ preventScroll: true }); }
    if (reticleNode) moveReticle(reticleNode, m.x, m.y);
    result.onFocus?.(m);
    if (announceIt) announce(m.label);
    onSelect?.(m);
  }

  if (svg) {
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-roledescription', 'chart');
    svg.setAttribute('aria-label', `${title}. ${marks.length} marks. Use arrow keys to step through marks, Enter to open.`);
    if (marks.length) {
      const first = plot.querySelector('.bx-mark[data-index="0"]');
      if (first) first.setAttribute('tabindex', '0');
      else { svg.setAttribute('tabindex', '0'); }
    }
    plot.addEventListener('keydown', event => {
      if (!marks.length) return;
      if (['ArrowRight', 'ArrowDown'].includes(event.key)) { event.preventDefault(); focusIndex(active + 1); }
      else if (['ArrowLeft', 'ArrowUp'].includes(event.key)) { event.preventDefault(); focusIndex(active - 1); }
      else if (event.key === 'Home') { event.preventDefault(); focusIndex(0); }
      else if (event.key === 'End') { event.preventDefault(); focusIndex(marks.length - 1); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (active >= 0) onActivate?.(marks[active]); }
    });
    plot.addEventListener('focusin', event => {
      const node = event.target.closest?.('.bx-mark');
      if (node && node.dataset.index !== undefined && Number(node.dataset.index) !== active) focusIndex(Number(node.dataset.index), { announceIt: true });
      else if (event.target === svg && active < 0 && marks.length) focusIndex(0);
    });
    plot.addEventListener('click', event => {
      const node = event.target.closest?.('.bx-mark');
      if (node && node.dataset.index !== undefined) { focusIndex(Number(node.dataset.index)); onActivate?.(marks[Number(node.dataset.index)]); }
    });
  }

  toggle.addEventListener('click', () => {
    const open = tableWrap.hidden;
    tableWrap.hidden = !open;
    toggle.setAttribute('aria-pressed', String(open));
    toggle.textContent = open ? 'Hide data' : 'Data';
    if (open && !tableWrap.childElementCount) tableWrap.append(h('button', { type: 'button', class: 'btn bx-btn-small bx-data-close', onclick: () => { toggle.click(); plot.querySelector('.bx-mark[tabindex="0"]')?.focus(); } }, 'Close data'), dataTable(table()));
  });

  return Object.assign(frame, { focusIndex, marks, result });
}

export function dataTable({ caption, columns, rows }) {
  const table = h('table', { class: 'bx-table bx-table-compact' },
    h('caption', { class: 'bx-visually-hidden' }, caption),
    h('thead', null, h('tr', null, columns.map(c => h('th', { scope: 'col' }, c)))),
    h('tbody', null, rows.map(cells => h('tr', null, cells.map((cell, i) => (i === 0 ? h('th', { scope: 'row' }, cell) : h('td', { class: typeof cell === 'string' && /^[\d.,×%-]+/.test(cell) ? 'bx-num' : null }, cell)))))));
  return table;
}

export function emptyState(plot, message) {
  mount(plot, h('p', { class: 'bx-empty', role: 'status' }, message));
  return { marks: [] };
}
