// Result detail: the full contract row, the comparability decision with its dimensions,
// every measurement with provenance, the receipts, the reproduction command and what
// was not tested. Flash-Next shows lifecycle checks and the numerical gate separately.
import { h, clear, mount } from '../dom.js';
import { loadDetail, deviceLabel } from '../data.js';
import { state, filtersToQuery } from '../state.js';
import { formatNumber, formatRatio, formatDateTime, validityTone, executionTone, claimTone, platformTone, text } from '../format.js';
import { statusCell } from '../charts/matrix.js';
import { dataTable } from '../a11y/chart-frame.js';

export async function renderDetail(container, index, id, { navigate }) {
  const entry = index.rows.find(r => r.id === id);
  mount(container, h('p', { class: 'bx-muted', role: 'status' }, 'Loading receipt…'));
  if (!entry) {
    mount(container, h('h1', { class: 'bx-h1', id: 'view-title' }, 'Row not found'), h('p', null, `No row with id ${id} is in the default dataset. History-only Doe observations are not expanded into detail files.`), backLink());
    return;
  }
  let row;
  try { row = await loadDetail(entry); } catch (error) {
    mount(container, h('h1', { class: 'bx-h1', id: 'view-title' }, 'Receipt unavailable'), h('p', null, `The detail file could not be loaded: ${error.message}`), backLink());
    return;
  }
  const validity = validityTone(row.comparability.valid);
  mount(container, 
    backLink(),
    h('header', { class: 'bx-detail-head' },
      h('p', { class: 'bx-eyebrow' }, `${row.source.ledger} · ${row.source.repo} @ ${row.source.commit?.slice(0, 9) ?? 'unknown commit'}`),
      h('h1', { class: 'bx-h1', id: 'view-title' }, row.subject.modelLabel ?? row.subject.implementation),
      h('div', { class: 'bx-badges' },
        statusCell(validity.label, validity),
        row.status.claim ? statusCell(`claim: ${row.status.claim}`, claimTone(row.status.claim)) : null,
        row.status.execution ? statusCell(`execution: ${row.status.execution}`, executionTone(row.status.execution)) : null,
        row.status.qualification ? h('span', { class: 'badge' }, row.status.qualification) : null,
        row.status.maturity ? h('span', { class: 'badge' }, row.status.maturity) : null)),
    section('Comparability decision', h('p', { class: 'bx-reason-large' }, row.comparability.reason),
      dataTable({ caption: 'Dimensions checked for comparability', columns: ['Dimension', 'Recorded value'], rows: [['Group', row.comparability.group], ...Object.entries(row.comparability.dimensions).map(([k, v]) => [k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase(), text(v)])] })),
    section('Configuration', dataTable({ caption: 'Subject, workload and device', columns: ['Field', 'Value'], rows: [
      ['Implementation', row.subject.implementation], ['Model', text(row.subject.model)], ['Family', text(row.subject.family)], ['Quantization', text(row.subject.quantization)],
      ['Runtime', text(row.subject.runtime)], ['Runtime version', text(row.subject.runtimeVersion)], ['Surface', text(row.subject.surface)],
      ['Workload', text(row.workload.id)], ['Workload mode', text(row.workload.mode)], ['Section', text(row.workload.section)], ['Decode profile', text(row.workload.decodeProfile)], ['Backend', text(row.workload.backend)],
      ['Device', deviceLabel(row)], ['Device identity', row.device.id ? `${row.device.id}${row.device.isolated ? ' (isolated: never merged with another machine)' : ''}` : 'unknown'],
      ['Comparator', row.comparator ? [row.comparator.name, row.comparator.model, row.comparator.dtype, row.comparator.binaryHash ? `binary ${row.comparator.binaryHash.slice(0, 12)}` : null].filter(Boolean).join(' · ') : 'none recorded'],
      ['Artifact', row.artifact ? [row.artifact.format, row.artifact.sizeLabel, row.artifact.hf?.published ? `published ${row.artifact.hf.repoId}` : 'not published'].filter(Boolean).join(' · ') : 'not recorded'],
      ['Precision (recorded)', row.artifact?.precision ? `${['weights', 'embeddings', 'lmHead', 'compute'].map(k => `${String(row.artifact.precision[k] ?? 'unknown').toUpperCase()} ${k === 'lmHead' ? 'LM head' : k}`).join(' · ')} — ${row.artifact.precision.source}` : 'not recorded'],
    ] })),
    row.artifact?.atlasUrl ? h('p', null, h('a', { href: row.artifact.atlasUrl }, 'Model formats and pipeline in the Doppler Atlas')) : null,
    section('Correctness', h('p', null, h('strong', null, text(row.status.correctness.status)), row.status.correctness.detail ? h('span', { class: 'bx-muted' }, ` — ${row.status.correctness.detail}`) : null)),
    section(`Measurements (${row.metrics.length})`, row.metrics.length ? dataTable({
      caption: 'Every recorded metric with its provenance',
      columns: ['Metric', 'Value', 'Comparator', 'Ratio', 'Uncertainty', 'Samples', 'Scope', 'State', 'Outcome', 'Source field'],
      rows: row.metrics.map(m => [
        `${m.label}${m.unit ? ` (${m.unit})` : ''}`, formatNumber(m.value), formatNumber(m.comparatorValue), formatRatio(m.ratio),
        m.uncertainty ? describeUncertainty(m.uncertainty) : 'none recorded',
        m.sampleCount === null ? 'unknown' : `${m.sampleCount}${m.comparatorSampleCount !== null && m.comparatorSampleCount !== m.sampleCount ? ` / ${m.comparatorSampleCount}` : ''} ${m.sampleUnit ?? ''}`.trim(),
        text(m.scope), text(m.thermalState), text(m.outcome), `${m.provenance.path} › ${m.provenance.field}`,
      ]),
    }) : h('p', { class: 'bx-empty' }, 'No measurements recorded for this row. Its evidence is capability or status only.')),
    section('Clocks', dataTable({ caption: 'Separate clocks as the source keeps them', columns: ['Clock', 'Value'], rows: [['executedAt', formatDateTime(row.clocks.executedAt)], ['reportedAt', formatDateTime(row.clocks.reportedAt)], ['contractFrozenAt', formatDateTime(row.clocks.contractFrozenAt)]] }),
      h('p', { class: 'bx-small bx-muted' }, 'File modification times never stand in for execution time; unknown stays unknown.')),
    section(`Evidence (${row.evidence.length})`, h('ul', { class: 'bx-evidence' }, row.evidence.map(e => h('li', null,
      h('span', { class: 'badge' }, e.role),
      ' ',
      e.publicUrl ? h('a', { href: e.publicUrl, target: '_blank', rel: 'noopener' }, e.path) : h('span', { class: 'bx-mono' }, e.path, h('span', { class: 'badge bx-badge-warn' }, ' local only')),
      e.sha256 ? h('span', { class: 'bx-small bx-muted bx-mono' }, ` sha256 ${e.sha256.slice(0, 12)}`) : null,
      e.required ? null : h('span', { class: 'bx-small bx-muted' }, ' (optional)'))))),
    row.reproduction ? section('Reproduce', h('pre', { class: 'bx-pre' }, row.reproduction.command),
      h('button', { type: 'button', class: 'btn bx-btn-small', onclick: () => navigator.clipboard?.writeText(row.reproduction.command) }, 'Copy command'),
      h('p', { class: 'bx-small' }, `Run from a checkout of ${row.reproduction.cwdRepo}. Requires: ${row.reproduction.requires.join('; ')}.`)) : section('Reproduce', h('p', { class: 'bx-muted' }, 'The ledger records no reproduction command for this row. The evidence links above hold the contract and raw receipts.')),
    row.lifecycle ? lifecycleSection(row.lifecycle) : null,
    row.compatibility ? section('Platform verification (verbatim)', h('ul', { class: 'bx-status-list' }, Object.entries(row.compatibility).map(([p, s]) => { const t = platformTone(s); return h('li', null, h('span', null, p), statusCell(`${t.word} (${text(s)})`, t)); }))) : null,
    section(`Limitations (${row.limitations.length})`, row.limitations.length ? h('ul', null, row.limitations.map(l => h('li', null, l))) : h('p', { class: 'bx-muted' }, 'None recorded.')),
    section(`Not tested (${row.untested.length})`, row.untested.length ? h('ul', null, row.untested.map(u => h('li', null, u))) : h('p', { class: 'bx-muted' }, 'Nothing listed as untested.')),
    row.privacyFlags.length ? section('Privacy', h('ul', null, row.privacyFlags.map(f => h('li', null, f)))) : null,
  );
  void navigate;
}

function backLink() {
  return h('p', null, h('a', { href: `#/explore?${filtersToQuery(state.filters)}`, class: 'bx-back' }, '← Back to Explore'));
}

function section(title, ...children) {
  return h('section', { class: 'bx-section card' }, h('div', { class: 'card-header' }, h('h2', { class: 'bx-h3' }, title)), h('div', { class: 'card-body' }, children));
}

function describeUncertainty(u) {
  if (Array.isArray(u.bounds)) return `${u.kind ?? 'interval'} ${formatNumber(u.bounds[0])}–${formatNumber(u.bounds[1])}${u.level ? ` (${Math.round(u.level * 100)}%)` : ''}${u.unit ? ` ${u.unit}` : ''}`;
  return JSON.stringify(u);
}

function lifecycleSection(lifecycle) {
  const gate = lifecycle.gate;
  return section('Lifecycle checks and numerical gate (kept separate)',
    h('h3', { class: 'bx-subheading' }, `Lifecycle checks: ${lifecycle.passed ? 'passed' : 'not all passed'}`),
    dataTable({ caption: 'Lifecycle probe cases', columns: ['Check', 'Result', 'Detail'], rows: lifecycle.checks.map(c => [c.name, c.passed ? 'passed' : 'failed', text(c.detail)]) }),
    h('p', { class: 'bx-small bx-muted' }, 'These establish the named short interactions. They are not an intelligence score and not a long-context pass.'),
    gate ? h('div', null,
      h('h3', { class: 'bx-subheading' }, `Numerical gate ${gate.policyId}: ${gate.passed ? 'passed' : 'open (failing)'}`),
      dataTable({ caption: 'Gate rows for the named profile', columns: ['Input', 'Tokens', 'Logits checked', 'Max abs error', 'Outside policy', 'Result'], rows: gate.rows.map(r => [r.id, text(r.inputTokens), formatNumber(r.logits), formatNumber(r.maxAbsoluteError), formatNumber(r.outsidePolicy), r.passed ? 'pass' : 'fail']) }),
      gate.candidates.length ? dataTable({ caption: 'Rejected long-input candidates', columns: ['Candidate', 'Max abs error', 'Outside policy', 'Result'], rows: gate.candidates.map(c => [c.label, formatNumber(c.maxAbsoluteError), formatNumber(c.outsidePolicy), c.passed ? 'pass' : 'fail']) }) : null,
      h('p', { class: 'bx-small bx-muted' }, `${gate.scopeOfVerdict}. Full-model qualified: ${gate.fullModelQualified ? 'yes' : 'no'}. Input token counts come from the report README, not the comparison JSON.`)) : h('p', { class: 'bx-muted' }, 'No gate comparison available.'));
}
