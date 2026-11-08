// About: the hypothesis, what exists versus what is designed, the data audit, the
// glossary of verbatim status strings, and the design provenance.
import { h, clear, mount } from '../dom.js';
import { dataTable } from '../a11y/chart-frame.js';

export async function renderAbout(container, index) {
  const [glossary, vendored] = await Promise.all([
    fetch('data/glossary.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
    fetch('design/VENDORED.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const a = index.audit;
  mount(container,
    h('h1', { class: 'bx-h1', id: 'view-title' }, 'About this explorer'),
    section('Hypothesis', h('p', null, 'One place where a visitor sees a benchmark result, opens its receipt, reproduces it, later runs the same configuration on their own device, compares answers blind, and contributes evidence. That loop is a hypothesis to test with users, not a claim that nobody else benchmarks or votes. Geekbench AI, Arena, Artificial Analysis and Hugging Face Fleet already cover large parts of this space. Doppler and Doe rows sit beside the baselines that exist in the receipts: Transformers.js for Doppler and Dawn for Doe. Reploid may coordinate runs later, never as a requirement.')),
    section('What exists and what is designed', h('p', null, h('a', { href: '#/device' }, 'Test my device prototype'), ' · ', h('a', { href: '#/judge' }, 'Judge prototype')), h('ul', null,
      h('li', null, h('strong', null, 'Exists: '), 'Explore, result detail, the chart suite and History, all fed by committed receipts in the Doppler and Doe repositories through read-only adapters.'),
      h('li', null, h('strong', null, 'Designed only: '), 'Test my device and Judge. They show states, not behavior. Nothing downloads, runs, votes or submits.'),
      h('li', null, h('strong', null, 'Not built: '), 'any backend. Contribution, submission and vote storage do not exist.'))),
    section('What the data supports today', dataTable({ caption: 'Audit of the built dataset', columns: ['Measure', 'Value'], rows: [
      ['Rows in the default dataset', String(a.rowCount)],
      ['Doppler scoreboard rows', String(a.byLedger['doppler-scoreboard'] ?? 0)],
      ['Doppler claimable rows', String(a.dopplerClaimStatus.claimable ?? 0)],
      ['Doe series', `${a.doeSeries.total} (${a.doeSeries.observations} observations, ${a.doeSeries.families} families)`],
      ['Doe series with a latest measurement', String(a.doeSeries.latestMeasured)],
      ['Doe series qualified', String(a.doeSeries.latestQualified)],
      ['Valid comparisons', Object.entries(a.comparability).filter(([k]) => k.endsWith(':valid')).map(([k, v]) => `${k.split(':')[0]} ${v}`).join(', ') || 'none'],
      ['Evidence links published', `${a.links.public} of ${a.links.total} (all point at tracked files in public repositories)`],
      ['Rows with no device identity', String(a.unknownDevice)],
      ['Machine labels redacted', String(a.privacy.redactedLabels)],
      ['Built from', `${index.repos.doppler.slug} ${index.repos.doppler.commit?.slice(0, 9)} · ${index.repos.doe.slug} ${index.repos.doe.commit?.slice(0, 9)} · ${index.builtAt}`],
    ] }), h('p', { class: 'bx-small bx-muted' }, 'Counts come from the normalized rows, not from the README of either repository. A row is "valid" only when its recorded comparability decision is valid.')),
    section('Models, recorded precision and findings',
      h('p', null, 'The ', h('a', { href: '#/models' }, 'Models page'), ' lists every Doppler catalog model with the precision fields recorded in the support inventory (weights, embeddings, LM head, compute), how it loads (format, storage reference, digest verification, placement as four separate fields), five pipeline states per declared mode with the field each was read from, and the code findings this project verified at a named commit. Published model ids stay as they are; where an id token promises one precision and the artifact records another, the row says so.'),
      h('p', null, 'A companion page, the ', h('a', { href: 'https://d4da.com/doppler/atlas/', target: '_blank', rel: 'noopener' }, 'Doppler Model Atlas'), ', was written by another session from code and manifests at doppler 3f821b78 and ran nothing. This explorer carries only what it re-verified itself: the inventory\u2019s recorded fields and the findings listed on Models. Items that page marks as reported but unchecked are not shown here.'),
      h('p', { class: 'bx-small bx-muted' }, `Models dataset: ${a.models?.catalog ?? 0} catalog models, ${a.models?.unmeasured ?? 0} without a measured row, ${a.models?.conversionOnly ?? 0} conversion-only configs, ${a.models?.findings ?? 0} findings (${Object.entries(a.models?.findingsByStatus ?? {}).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}). Comparability now requires affirmative receipt evidence; ${a.precisionDisagreements ?? 0} rows carry a precision/id disagreement note.`)),
    section('Rules the pages follow', h('ul', null,
      h('li', null, 'Unknown stays unknown. No value is zero-filled, estimated or inferred from file times.'),
      h('li', null, 'Status strings are copied verbatim from each ledger and explained in the glossary below. The explorer adds no status of its own.'),
      h('li', null, 'Rows are ranked only inside one comparability group (workload, surface, decode profile, host and recorded precision) and only when both decisions are valid. A Doppler decision is valid only on affirmative receipt evidence: a comparable lane declared, the pair marked comparable, no fairness problem, and a passing correctness gate.'),
      h('li', null, 'No composite score. Quality is categorical in these ledgers, so no quality axis and no Pareto frontier are drawn.'),
      h('li', null, 'Bars keep a zero baseline; dot and scatter axes may be bounded when labeled.'),
      h('li', null, 'Every chart has a text summary, a data table and keyboard stepping. The WebGL2 layer draws only the dense History view, redraws only on change, and is suspended while a device test would run.'),
      h('li', null, 'Flash-Next appears as one lifecycle row. Its short-chat checks and its open long-context numerical gate are two separate fields.'))),
    glossary ? section('Glossary of verbatim status strings', ...Object.entries(glossary.ledgers).map(([ledger, tables]) => h('div', null, h('h3', { class: 'bx-subheading' }, ledger, ' ', h('span', { class: 'bx-small bx-muted' }, `defined in ${tables.defined_in}`)), ...Object.entries(tables).filter(([k, v]) => typeof v === 'object').map(([field, entries]) => dataTable({ caption: `${ledger} ${field}`, columns: [field, 'meaning'], rows: Object.entries(entries).map(([k, v]) => [k, v]) }))))) : null,
    vendored ? section('Design provenance', h('p', null, 'The base styles are vendored from Reploid: its RD bundle verbatim and its Poolday tokens with the scope selector rewritten so this app can read them without opting out of RD. Conventions were adopted by reading, not copying, from Simulatte world-ui, Doppler xray and the Doe inventory dashboard.'), dataTable({ caption: 'Vendored files', columns: ['File', 'Source', 'Commit', 'Transform'], rows: vendored.files.map(f => [f.output, `${f.source.repo}/${f.source.path}`, f.source.commit.slice(0, 9), f.transform]) }), h('ul', null, vendored.conventions.map(c => h('li', null, h('span', { class: 'bx-mono bx-small' }, c.from), ': ', c.adopted)))) : null,
    section('Limitations of this prototype', h('ul', null,
      h('li', null, 'Doppler rows carry no GPU identity; their compare receipts record the host platform only.'),
      h('li', null, 'Doe rows in the default dataset are the latest measurement of each series; all observations are in History, and history-only rows have no detail file.'),
      h('li', null, 'Reproduction commands require a local checkout and model artifacts; they are shown, not runnable from the page.'),
      h('li', null, 'The interference measurement uses a proxy WebGPU workload, not Doppler itself.'))),
  );
}

function section(title, ...children) {
  return h('section', { class: 'bx-section card' }, h('div', { class: 'card-header' }, h('h2', { class: 'bx-h3' }, title)), h('div', { class: 'card-body' }, children));
}
