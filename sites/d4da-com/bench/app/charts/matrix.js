// Matrices are real tables. A compatibility matrix answers "will it work for me" before
// "how fast"; a status matrix shows how the evidence is distributed across the source's
// own status vocabulary. Cells carry a shape glyph, a tone and the verbatim word.
import { h, s } from '../dom.js';
import { chartFrame } from '../a11y/chart-frame.js';
import { symbolPath } from './marks-svg.js';
import { platformTone, executionTone, claimTone, text } from '../format.js';

export function glyph(shape, tone) {
  const svg = s('svg', { class: `bx-glyph bx-tone-${tone}${shape === 'ring' || shape === 'cross' ? ' bx-mark-hollow' : ''}`, viewBox: '-8 -8 16 16', width: 14, height: 14, 'aria-hidden': 'true', focusable: 'false' });
  svg.append(s('path', { d: symbolPath(shape, 5.5), class: 'bx-mark-glyph' }));
  return svg;
}

export function statusCell(word, { tone, shape }) {
  return h('span', { class: `bx-status bx-tone-${tone}` }, glyph(shape, tone), h('span', null, word));
}

export function compatibilityMatrix({ id, rows }) {
  const subjects = rows.filter(r => r.compatibility && Object.keys(r.compatibility).length);
  const platforms = [...new Set(subjects.flatMap(r => Object.keys(r.compatibility)))];
  const byModel = new Map();
  for (const r of subjects) {
    const key = r.subject.model ?? r.id;
    if (!byModel.has(key)) byModel.set(key, { label: r.subject.modelLabel ?? key, compat: r.compatibility, quant: r.subject.quantization, id: r.id });
  }
  const models = [...byModel.values()].sort((a, b) => a.label.localeCompare(b.label));
  const counts = { pass: 0, fail: 0, unmeasured: 0 };
  for (const m of models) for (const p of platforms) { const w = platformTone(m.compat[p]).word; if (counts[w] !== undefined) counts[w]++; }
  return chartFrame({
    id,
    title: 'Model support',
    question: 'Will this model run on my platform at all, before asking how fast?',
    summary: models.length
      ? `${models.length} Doppler models across ${platforms.join(', ')}: ${counts.pass} pass, ${counts.fail} fail, ${counts.unmeasured} unmeasured cells. "Unmeasured" means no verification record exists; it is not a failure. Doe rows record no per-platform matrix and are not shown here.`
      : 'No row under the current filters carries a per-platform verification record.',
    render(plot) {
      if (!models.length) { plot.append(h('p', { class: 'bx-empty' }, 'No compatibility records in the current selection.')); return { marks: [] }; }
      plot.append(h('table', { class: 'bx-table bx-matrix' },
        h('caption', { class: 'bx-visually-hidden' }, 'Verification status per model and platform, verbatim from the Doppler scoreboard'),
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Model'), platforms.map(p => h('th', { scope: 'col' }, p)))),
        h('tbody', null, models.map(m => h('tr', null,
          h('th', { scope: 'row' }, h('a', { href: `#/row/${encodeURIComponent(m.id)}` }, m.label), m.quant ? h('span', { class: 'bx-muted' }, ` ${m.quant}`) : null),
          platforms.map(p => { const t = platformTone(m.compat[p]); return h('td', { title: text(m.compat[p]) }, statusCell(t.word, t)); }))))));
      return { marks: [] };
    },
    table: () => ({ caption: 'Compatibility matrix', columns: ['Model', ...platforms], rows: models.map(m => [m.label, ...platforms.map(p => text(m.compat[p]))]) }),
  });
}

export function statusMatrix({ id, rows }) {
  const doppler = rows.filter(r => r.ledger === 'doppler-scoreboard');
  const doe = rows.filter(r => r.ledger === 'doe-cube');
  const tallyBy = (list, pick) => { const m = new Map(); for (const r of list) { const k = pick(r) ?? 'none'; m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const dopplerClaims = tallyBy(doppler, r => r.status.claim);
  const doeExec = tallyBy(doe, r => r.status.execution);
  const doeVerdict = tallyBy(doe, r => r.status.verdict);
  const validity = tallyBy(rows, r => (r.comparability.valid === true ? 'valid comparison' : r.comparability.valid === false ? 'not comparable' : 'undecided'));
  return chartFrame({
    id,
    title: 'Test status',
    question: 'How is the current selection distributed across claim, execution and verdict strings?',
    summary: `${rows.length} rows: ${validity.map(([k, v]) => `${v} ${k}`).join(', ')}. Doppler claim statuses and Doe execution and verdict strings are shown verbatim; see the glossary for their meaning.`,
    render(plot) {
      const block = (title, entries, toneFor) => h('div', { class: 'bx-status-block' },
        h('h4', { class: 'bx-subheading' }, title),
        entries.length ? h('ul', { class: 'bx-status-list' }, entries.map(([k, v]) => h('li', null, statusCell(k, toneFor(k)), h('span', { class: 'bx-num' }, String(v))))) : h('p', { class: 'bx-muted' }, 'none in selection'));
      const maximum = Math.max(1, ...validity.map(([, count]) => count));
      const display = { 'valid comparison': ['Matched tests', 'ok'], 'not comparable': ['Not comparable', 'bad'], undecided: ['Not established', 'muted'] };
      plot.append(h('div', { class: 'bx-status-bars' }, validity.map(([key, value]) => {
        const [label, tone] = display[key];
        return h('div', { class: 'bx-status-bar' },
          h('div', { class: 'bx-bar-label' }, label, h('span', { class: 'bx-num' }, value.toLocaleString())),
          h('div', { class: 'bx-bar-track' }, h('div', { class: `bx-bar-fill bx-bar-${tone}`, style: { width: `${100 * value / maximum}%` } })));
      })), h('details', { class: 'bx-chart-info' }, h('summary', null, 'Status by source'),
        h('div', { class: 'bx-status-grid' },
          block('Doppler', dopplerClaims, claimTone),
          block('Doe execution', doeExec, executionTone),
          block('Doe reported outcomes', doeVerdict, k => (k === 'reported-comparable' || k === 'reproducible-win' ? { tone: 'ok', shape: 'circle' } : /fail|incomparable/.test(k) ? { tone: 'bad', shape: 'cross' } : { tone: 'muted', shape: 'ring' })))));
      return { marks: [] };
    },
    table: () => ({ caption: 'Status counts', columns: ['Axis', 'Status', 'Rows'], rows: [...validity.map(([k, v]) => ['comparability', k, String(v)]), ...dopplerClaims.map(([k, v]) => ['doppler claim', k, String(v)]), ...doeExec.map(([k, v]) => ['doe execution', k, String(v)]), ...doeVerdict.map(([k, v]) => ['doe verdict', k, String(v)])] }),
  });
}
