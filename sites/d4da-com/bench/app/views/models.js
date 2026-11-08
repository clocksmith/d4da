// Models: every Doppler catalog model with its recorded precision, how it loads,
// what was measured, the five pipeline states per declared mode, and the code
// findings this project verified. Nothing on this page is a measurement: measured
// runs live in Explore and in each result detail. A model with no measured row says
// so instead of showing an empty row.
import { h, mount } from '../dom.js';
import { loadModels } from '../data.js';
import { statusCell } from '../charts/matrix.js';
import { dataTable } from '../a11y/chart-frame.js';
import { text, plural } from '../format.js';

const STATE_LABELS = {
  configOnly: 'config only', artifactExists: 'artifact exists', loaderAccepts: 'loader accepts',
  executionSucceeds: 'execution succeeds', correctnessPasses: 'correctness passes',
};
const up = value => (value == null ? 'unknown' : String(value).toUpperCase());
const stateTone = value => (value === 'yes' ? { tone: 'ok', shape: 'circle' } : value === 'no' ? { tone: 'bad', shape: 'cross' } : { tone: 'muted', shape: 'ring' });
const lifecycleTone = (field, value) => {
  if (value == null) return { tone: 'muted', shape: 'square' };
  if (field === 'runtime') return value === 'active' ? { tone: 'ok', shape: 'circle' } : { tone: 'warn', shape: 'triangle' };
  if (value === 'verified' || value === 'pass' || value === 'ready') return { tone: 'ok', shape: 'circle' };
  if (value === 'failed' || value === 'fail') return { tone: 'bad', shape: 'cross' };
  return { tone: 'muted', shape: 'ring' };
};
const findingTone = status => (status === 'fixed' ? { tone: 'ok', shape: 'circle' } : status === 'fail-closed' ? { tone: 'warn', shape: 'triangle' } : { tone: 'bad', shape: 'cross' });

export function precisionText(p) {
  return p ? `${up(p.weights)} weights · ${up(p.embeddings)} embeddings · ${up(p.lmHead)} LM head · ${up(p.compute)} compute` : 'not recorded';
}

export async function renderModels(container, index, { navigate } = {}) {
  mount(container, h('p', { class: 'bx-muted', role: 'status' }, 'Loading models…'));
  let data;
  try { data = await loadModels(); } catch (error) {
    mount(container, h('h1', { class: 'bx-h1', id: 'view-title' }, 'Models unavailable'), h('p', null, `data/models.json could not be loaded (${error.message}). Run npm run build:data.`));
    return;
  }
  const models = data.models;
  const unmeasured = models.filter(m => m.measured.count === 0);
  const findingsById = new Map(data.findings.map(f => [f.id, f]));
  const clusters = new Map();
  for (const model of models) {
    const label = model.typeCluster?.label ?? 'Unclassified';
    if (!clusters.has(label)) clusters.set(label, []);
    clusters.get(label).push(model);
  }
  mount(container,
    h('header', { class: 'bx-detail-head' },
      h('p', { class: 'bx-eyebrow' }, `doppler @ ${data.repo?.commit?.slice(0, 9) ?? 'unknown commit'} · support inventory updated ${text(data.source?.updated)} · findings inspected at ${text(data.source?.findingsInspectedAt)}`),
      h('h1', { class: 'bx-h1', id: 'view-title' }, 'Models'),
      h('p', { class: 'bx-summary', id: 'models-summary', dataset: { unmeasured: String(unmeasured.length), models: String(models.length) } },
        `${plural(models.length, 'catalog model')} · ${models.length - unmeasured.length} with measured rows · ${unmeasured.length} without a measured result · ${plural(data.conversionOnly.length, 'conversion-only config')} · ${plural(data.findings.length, 'verified finding')}`),
      h('p', { class: 'bx-small bx-muted' }, 'Declared by Doppler’s catalog and support inventory at the commit above; precision fields are the recorded artifact fields, not the model id. This page ran nothing. Measured numbers live in Explore and in each result detail.')),
    ...[...clusters.entries()].map(([label, list]) => section(`${label} (${list.length})`, modelsTable(list, findingsById))),
    section(`Configs with no artifact (${data.conversionOnly.length})`,
      h('p', { class: 'bx-small bx-muted' }, 'Conversion configs with no catalog entry, no artifact and no verification. Their only pipeline state is "config only"; the status strings are the inventory’s own.'),
      h('details', { class: 'bx-details' }, h('summary', null, `Show the ${data.conversionOnly.length} configs`),
        dataTable({ caption: 'Conversion-only configs', columns: ['Config', 'Family', 'Precision (recorded)', 'Inventory status', 'Next action'],
          rows: data.conversionOnly.map(c => [c.modelBaseId ?? c.conversionConfig ?? 'unknown', text(c.family), precisionText(c.precision), text(c.status), text(c.nextAction)]) }))),
    section(`Code findings (${data.findings.length}) read at doppler ${text(data.source?.findingsInspectedAt)}`,
      h('p', { class: 'bx-small bx-muted' }, 'Each finding names the files it was read from, who verified it and how, and the commits that fixed it. Findings attach to the commit inspected, never to a historical benchmark receipt. "Fail-closed" means the runtime now refuses the lane instead of running it unverified.'),
      h('ul', { class: 'bx-findings' }, data.findings.map(f => findingItem(f)))));
}

function modelsTable(list, findingsById) {
  return h('table', { class: 'bx-table bx-table-rows bx-models-table' },
    h('caption', { class: 'bx-visually-hidden' }, 'Catalog models'),
    h('thead', null, h('tr', null, ['Model', 'Precision (recorded)', 'Lifecycle', 'Loading', 'Measured', 'Findings'].map(c => h('th', { scope: 'col' }, c)))),
    h('tbody', null, list.map(model => modelRow(model, findingsById))));
}

function modelRow(model, findingsById) {
  const lc = model.lifecycle ?? {};
  const loading = model.loading;
  const verification = loading.verification
    ? `${text(loading.verification.hashAlgorithm)} digests on ${loading.verification.hashedShards}/${loading.verification.shards} shards (local manifest)`
    : 'no local manifest; digests not read by this page';
  const storage = loading.storageRef
    ? (loading.storageRef.kind === 'huggingface' ? `Hugging Face ${loading.storageRef.repoId} @ ${loading.storageRef.revision?.slice(0, 9) ?? 'unknown'} · ${loading.storageRef.path}` : `URL ${loading.storageRef.path}`)
    : 'no published location recorded';
  const findings = model.findings.map(id => findingsById.get(id)).filter(Boolean);
  return h('tr', { class: 'bx-model-row', dataset: { model: model.modelId } },
    h('th', { scope: 'row', 'data-label': 'Model' },
      h('span', { class: 'bx-row-link' }, model.label),
      h('div', { class: 'bx-muted bx-mono bx-small' }, model.modelId),
      h('div', { class: 'bx-small' }, `modes: ${model.modes.join(', ') || 'none declared'}${model.sizeLabel ? ` · ${model.sizeLabel}` : ''}${model.quickstart ? ' · quickstart' : ''}`),
      h('details', { class: 'bx-details' }, h('summary', null, 'Pipeline states by mode'),
        model.pipelines.length ? dataTable({ caption: `Pipeline states for ${model.modelId}`, columns: ['Mode', ...Object.values(STATE_LABELS)],
          rows: model.pipelines.map(p => [p.mode, ...Object.keys(STATE_LABELS).map(key => stateCell(p.states[key]))]) })
          : h('p', { class: 'bx-empty' }, 'The catalog declares no mode for this model.'),
        h('p', { class: 'bx-small bx-muted' }, 'Hover or focus a state for the field it was read from. "loader accepts" has no receipt of its own in Doppler and is shown only when a run for that mode reached a result.'))),
    h('td', { 'data-label': 'Precision (recorded)' },
      h('span', null, precisionText(model.precision)),
      model.precision ? h('div', { class: 'bx-small bx-muted' }, `source: ${model.precision.source}`) : null,
      ...model.precisionNotes.map(note => h('div', { class: 'bx-small bx-tone-warn' }, note))),
    h('td', { 'data-label': 'Lifecycle' },
      statusCell(`runtime: ${text(lc.runtime)}`, lifecycleTone('runtime', lc.runtime)),
      statusCell(`tested: ${text(lc.tested)}${lc.result ? ` (${lc.result})` : ''}`, lifecycleTone('tested', lc.tested)),
      h('div', { class: 'bx-small bx-muted' }, lc.lastVerifiedAt ? `last verified ${lc.lastVerifiedAt}${lc.surfaces?.length ? ` on ${lc.surfaces.join(', ')}` : ''}` : 'no verification date recorded'),
      model.inventoryStatus ? h('div', { class: 'bx-small bx-muted' }, `inventory: ${model.inventoryStatus}`) : null),
    h('td', { 'data-label': 'Loading' },
      h('div', null, `format: ${text(loading.format)}`),
      h('div', { class: 'bx-small' }, `storage: ${storage}`),
      h('div', { class: 'bx-small' }, `verification: ${verification}`),
      h('div', { class: 'bx-small bx-muted' }, `placement: ${[loading.placement.localManifest ? 'local manifest' : null, loading.placement.hfPublished ? 'Hugging Face' : null, loading.placement.curated ? 'curated' : null].filter(Boolean).join(', ') || 'none recorded'}`)),
    h('td', { 'data-label': 'Measured' },
      model.measured.count > 0
        ? h('a', { href: `#/explore?q=${encodeURIComponent(model.modelId)}`, class: 'bx-row-link' }, plural(model.measured.count, 'measured row'))
        : h('span', { class: 'bx-unmeasured' }, 'No measured result'),
      model.measured.correctness.length ? h('div', { class: 'bx-small bx-muted' }, `correctness: ${model.measured.correctness.join(', ')}`) : null,
      model.measured.claims.length ? h('div', { class: 'bx-small bx-muted' }, `claims: ${model.measured.claims.join(', ')}`) : null),
    h('td', { 'data-label': 'Findings' },
      findings.length ? h('ul', { class: 'bx-metric-list' }, findings.map(f => h('li', null, statusCell(f.status, findingTone(f.status)), ' ', h('a', { href: `#finding-${f.id}` }, `${f.id} ${f.title}`)))) : h('span', { class: 'bx-muted' }, 'none recorded')));
}

function stateCell(state) {
  const title = `${state.source}${state.detail ? ` — ${state.detail}` : ''}`;
  return h('span', { class: 'bx-pipeline-state', title, tabindex: '0', 'aria-label': `${state.value}: ${title}` }, statusCell(state.value, stateTone(state.value)));
}

function findingItem(f) {
  const scope = f.scope?.all ? 'every model' : [
    f.scope?.modelIds?.length ? `models ${f.scope.modelIds.join(', ')}` : null,
    f.scope?.families?.length ? `families ${f.scope.families.join(', ')}` : null,
    f.scope?.modes?.length ? `modes ${f.scope.modes.join(', ')}` : null,
    f.scope?.conversionConfigs?.length ? `configs ${f.scope.conversionConfigs.map(c => c.split('/').pop()).join(', ')}` : null,
  ].filter(Boolean).join('; ') || 'unspecified';
  return h('li', { class: 'bx-finding', id: `finding-${f.id}` },
    h('div', null, statusCell(f.status, findingTone(f.status)), ' ', h('strong', null, `${f.id} · ${f.title}`)),
    h('p', { class: 'bx-small' }, f.summary),
    h('p', { class: 'bx-small bx-muted bx-finding-meta' }, `Scope: ${scope}.`),
    h('p', { class: 'bx-small bx-finding-meta' }, 'Read at ', h('a', { href: f.links.inspectedAt, target: '_blank', rel: 'noopener' }, `doppler ${f.inspectedAt}`), ': ',
      ...f.links.files.flatMap((file, i) => [i ? ', ' : '', h('a', { href: file.url, target: '_blank', rel: 'noopener', class: 'bx-mono' }, `${file.path}${file.line ? `:${file.line}` : ''}`)])),
    f.links.fixedIn.length ? h('p', { class: 'bx-small bx-finding-meta' }, 'Fixed in ', ...f.links.fixedIn.flatMap((c, i) => [i ? ', ' : '', h('a', { href: c.url, target: '_blank', rel: 'noopener', class: 'bx-mono' }, c.sha)])) : h('p', { class: 'bx-small bx-finding-meta' }, 'Not fixed.'),
    f.evidence.length ? h('p', { class: 'bx-small bx-muted bx-finding-meta' }, `Evidence: ${f.evidence.join(', ')}.`) : null,
    h('p', { class: 'bx-small bx-muted bx-finding-meta' }, `Verified by: ${f.verifiedBy}`));
}

function section(title, ...children) {
  return h('section', { class: 'bx-section', 'aria-labelledby': null }, h('h2', { class: 'bx-h2' }, title), ...children);
}
