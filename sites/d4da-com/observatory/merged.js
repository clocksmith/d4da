// The site layer on the merged page. The page itself is the Doppler demo,
// unchanged: conversation, streaming, cancelling, the token inspector and its
// branches, activity grids, recordings and precision tools all run from the
// demo's own modules. This layer adds what the demo does not have: one identity
// per run, linking an answer to its branches, its settings and hardware, what
// was recorded and left out, and comparison between runs.
//
// It reads the demo's state and never drives the model itself, so the model is
// loaded once, by the demo, and everything here describes what the demo ran.

import { state as demo } from '/doppler/demo/ui/state.js';
import { getActivationRecording, openActivationRecording } from '/doppler/demo/ui/activation-grid/index.js';
import { encodeRecording } from '/doppler/demo/ui/activation-grid/recording-codec.js';
import { getTokenInspectorSelection, selectToken } from '/doppler/demo/ui/token-inspector/index.js';
import { loadFlags } from './flags.js';
import { describeRuntime, validateRuntimes } from './runtimes.js';
import { answerIndex, sequencePosition, createRun, describeCaptures, describeComparison, findParent, serializeRun, validateRun } from './shared-run.js';
import { give } from './handoff.js';
import { createSelection } from './selection.js';
import { renderJourney } from './views/journey.js';
import { openInspector } from './viz/inspect.js';
import { where as whereRan } from './viz/dom.js';
import { cardTable, modeBadge, modeOf, mountNav, offerDownload, pageHref, readSavedText } from './site.js';

// The selection this site's views share. The first of the two compared runs is
// the selected run; the demo's own token inspector follows and leads the
// selected token when the selected run is the answer the demo is showing.
const KEPT_RECORDINGS = 3;
const selection = createSelection();
const site = { runs: [], selection, currentId: null, demoToken: -1, demoPosition: null, runtime: null, flags: null, search: globalThis.location?.search ?? '', seen: new WeakSet(), problems: [] };
Object.defineProperties(site, {
  firstId: { get: () => selection.get().runId, set: (id) => { selection.select({ runId: id }); } },
  secondId: { get: () => selection.get().compareRunId, set: (id) => { selection.select({ compareRunId: id }); } },
});
globalThis.__DOPPLER_SITE__ = site;

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'on') for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
    else if (key === 'data') Object.assign(node.dataset, value);
    else if (key === 'attrs') for (const [name, text] of Object.entries(value)) node.setAttribute(name, text);
    else if (value !== null && value !== undefined && value !== false) node[key] = value;
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const $ = (id) => document.getElementById(id);
const short = (run) => run.id.slice(4, 10);
const KINDS = { answer: 'Answer', branch: 'Branch', benchmark: 'Benchmark answer', 'recorded-example': 'Recorded example', file: 'Opened file' };

// ------------------------------------------------------------ run identity

// Which runtime this page loads: fixed by the page itself, not by the visitor.
async function pageRuntime() {
  const id = document.querySelector('meta[name="doppler-site-runtime"]')?.content ?? 'hosted';
  const response = await fetch(new URL('./config/runtimes.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error(`Runtimes file unavailable (HTTP ${response.status}).`);
  const config = validateRuntimes(await response.json());
  const entry = config.runtimes[id];
  if (!entry) throw new Error(`This page names a runtime, "${id}", that the site does not list.`);
  // The preview page is only for a visitor who turned the preview on.
  if (entry.flag && site.flags?.[entry.flag]?.enabled !== true) { location.replace(pageHref('ask', site.flags, '')); return null; }
  site.search = id === 'hosted' ? location.search : `${location.search}${location.search ? '&' : '?'}runtime=${id}`;
  const runtime = { id, ...entry, release: null, version: null };
  try {
    const release = await fetch(new URL(entry.release, new URL('./', import.meta.url)), { cache: 'no-store' });
    if (release.ok) { const body = await release.json(); runtime.release = { sourceCommit: body.runtime?.sourceCommit ?? null, version: body.runtime?.version ?? null, label: body.runtime?.label ?? null }; }
  } catch { /* the runtime then reports only its own version */ }
  try { runtime.version = (await import('doppler-gpu/compat')).DOPPLER_VERSION ?? null; } catch { /* a recorded example can still be shown */ }
  return runtime;
}

async function adopt(receipt) {
  // A replay of the demo's saved example was not run here: its hardware and
  // runtime are whatever the recording says, and this page's are not claimed for it.
  const recorded = Boolean(receipt.recording);
  const environment = recorded
    ? { runtimeVersion: receipt.fingerprint?.identity?.runtime?.version ?? null, runtimeCommit: null, runtimeChannel: 'recording', userAgent: receipt.fingerprint?.identity?.browser?.userAgent ?? null }
    : { runtimeVersion: site.runtime?.version ?? null, runtimeCommit: site.runtime?.release?.sourceCommit ?? null, runtimeChannel: site.runtime?.id ?? null, userAgent: navigator.userAgent };
  const prompt = recorded ? (receipt.recording?.prompt ?? demo.lastRun?.prompt ?? '') : (demo.lastRun?.prompt ?? demo.branchPrompt ?? '');
  // A replayed recording keeps its captures in the demo's activity view, not in
  // the receipt. When that recording is this very answer, its captures are the run's.
  const open = getActivationRecording();
  const sameAnswer = open?.trace && Array.isArray(open.generatedTokenIds) && open.generatedTokenIds.length === receipt.generatedTokenIds.length
    && open.generatedTokenIds.every((id, i) => id === receipt.generatedTokenIds[i]);
  if (!receipt.activationTrace && sameAnswer) receipt = { ...receipt, activationTrace: open.trace };
  const draft = await createRun({ receipt, prompt, environment, kind: recorded ? 'recorded-example' : 'answer' });
  const parent = findParent(draft, site.runs);
  const run = parent ? await createRun({ receipt, prompt, environment, parent, createdAt: draft.createdAt }) : draft;
  // The activity values live in the demo's recording, not in the receipt. When
  // that recording is this answer, the run carries it, so a saved run can bring
  // the grids back. A recording that could not be packed is left out, and said so.
  if (sameAnswer) {
    // The encoded recording carries the activity trace the detailed views read, so
    // the run does not also hold a second, unencoded copy of it.
    try { run.activityRecording = encodeRecording(open); run.activityTrace = null; }
    catch (error) { site.problems.push(`Run ${short(run)} could not keep its activity recording: ${error.message}`); }
    // A recording is tens of megabytes. Only the most recent answers made here keep
    // theirs; an older one says it was let go. Save a run to keep its grids for good.
    const holding = site.runs.filter((item) => item.activityRecording && !item.opened);
    for (const old of holding.slice(0, Math.max(0, holding.length - (KEPT_RECORDINGS - 1)))) { old.activityRecording = null; old.recordingReleased = true; }
  }
  site.runs.push(run);
  // The demo is showing this answer now, so its token inspector speaks for this run.
  site.currentId = run.id;
  site.demoToken = -1;
  if (!site.firstId || !recorded) {
    site.firstId = run.id;
    // Offer the most recent earlier run that asked exactly the same question, if there is one.
    const same = (other) => other.id !== run.id && other.model.manifestHash === run.model.manifestHash && other.inputTokenIds && run.inputTokenIds
      && other.inputTokenIds.length === run.inputTokenIds.length && other.inputTokenIds.every((id, i) => id === run.inputTokenIds[i]);
    site.secondId = site.runs.findLast(same)?.id ?? null;
  }
  render();
}

function gridPosition() {
  const control = document.getElementById('activation-position');
  return control && Number(control.max) > 0 ? Number(control.value) : null;
}

// Whether the recording open in the demo's grids is this run's answer.
function gridsShow(runId) {
  const run = site.runs.find((item) => item.id === runId);
  const open = getActivationRecording();
  return Boolean(run && Array.isArray(open?.generatedTokenIds) && open.generatedTokenIds.length === run.tokens.length
    && open.generatedTokenIds.every((id, i) => id === run.tokens[i].tokenId));
}

// The demo publishes each completed answer, branch and opened recording as its
// last inspection. Watching that one field is the whole coupling to the demo.
function watchDemo() {
  setInterval(() => {
    const receipt = demo.lastInspection;
    if (!receipt || site.seen.has(receipt) || demo.generating) return;
    site.seen.add(receipt);
    adopt(receipt).catch((error) => { site.problems.push(String(error.message)); render(); });
  }, 300);
  // A token picked in the demo's inspector becomes the selected position here.
  setInterval(() => {
    const picked = getTokenInspectorSelection();
    if (picked === site.demoToken) return;
    site.demoToken = picked;
    const run = site.runs.find((item) => item.id === site.currentId);
    if (run && picked >= 0 && selection.get().runId === run.id) selection.select({ position: sequencePosition(run, picked) });
  }, 300);
  // The demo's activity grids have their own position control. When the grids
  // show the selected run, moving it moves the selection, except while an answer
  // is being generated and the grids are following it.
  setInterval(() => {
    const at = gridPosition();
    if (at === site.demoPosition) return;
    site.demoPosition = at;
    if (at !== null && !demo.generating && gridsShow(selection.get().runId)) selection.select({ position: at });
  }, 300);
  // And a position picked in this site's views moves the demo's inspector to that token.
  selection.subscribe((state, changed) => {
    if (changed.includes('position') && state.runId === site.currentId && state.position !== null) {
      const run = site.runs.find((item) => item.id === state.runId);
      const index = run ? answerIndex(run, state.position) : null;
      if (index !== null && index !== getTokenInspectorSelection()) { site.demoToken = index; try { selectToken(index); } catch { /* the inspector is not open */ } }
    }
    // The grids follow the selected position when they show the selected run.
    if (changed.includes('position') && state.position !== null && !demo.generating && gridsShow(state.runId)) {
      const control = document.getElementById('activation-position');
      if (control && Number(control.value) !== state.position && state.position <= Number(control.max)) {
        site.demoPosition = state.position;
        control.value = String(state.position);
        control.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    render();
  });
}

// ------------------------------------------------------------------ views

// Brings a run's grids back: hands its recording to the demo, which shows the
// answer and its activity as a recorded run. Nothing is run on this device.
function showGrids(run) {
  try {
    openActivationRecording(run.activityRecording, serializeRun(run).length);
    site.currentId = run.id;
    site.demoToken = -1;
    site.firstId = run.id;
    document.getElementById('inspection-workspace')?.scrollIntoView({ block: 'start' });
  } catch (error) {
    site.problems.push(`Run ${short(run)}: its grids could not be shown: ${error.message}`);
  }
  render();
}

// Two files. The plain one is the run: answer, settings, hardware, layer outputs.
// The one with grids adds the demo's activity recording and is compressed,
// because that recording is tens of megabytes.
async function save(run, { grids = false } = {}) {
  try {
    // A plain run file carries the answer, not the detailed activity: neither the
    // encoded grids nor the activity trace the detailed views read. Both stay in
    // the file saved with grids.
    const text = serializeRun(grids ? { ...run, activityTrace: run.activityRecording ? null : run.activityTrace } : { ...run, activityRecording: null, activityTrace: null });
    const saved = await offerDownload(text, `doppler-${run.id}${grids ? '-with-grids' : ''}.json`, { compress: grids });
    $('site-open-status').textContent = `Saved ${saved.name}, ${(saved.bytes / 2 ** 20).toFixed(1)} MB${grids ? ', with its activity grids' : run.activityRecording ? ', without its activity grids' : ''}.`;
  } catch (error) {
    $('site-open-status').textContent = `Could not save: ${error.message}`;
  }
}

async function openFiles(files) {
  const notes = [];
  for (const file of files) {
    try {
      const run = validateRun(JSON.parse(await readSavedText(file)));
      run.opened = true; // Opened from a file: its recording is the visitor's, and stays.
      if (!site.runs.some((existing) => existing.id === run.id)) site.runs.push(run);
      if (!site.secondId && site.firstId && site.firstId !== run.id) site.secondId = run.id;
      else if (!site.firstId) site.firstId = run.id;
    } catch (error) {
      notes.push(`${file.name}: ${error instanceof SyntaxError ? 'This file is not JSON.' : error.message}`);
    }
  }
  $('site-open-status').textContent = notes.join(' ');
  $('site-open').value = '';
  render();
}

function describeRun(run) {
  const parent = run.parent ? site.runs.find((candidate) => candidate.id === run.parent.runId) : null;
  const origin = run.parent
    ? `Branch of ${parent ? short(parent) : 'a run that is not open'} at answer token ${run.parent.index + 1}${run.parent.tokenText !== null ? `, with "${run.parent.tokenText}" put there` : ''}`
    : (KINDS[run.kind] ?? 'Run');
  const where = [[run.environment.adapter?.vendor, run.environment.adapter?.architecture].filter(Boolean).join(' '),
    run.environment.runtimeVersion ? `Doppler ${run.environment.runtimeVersion}${run.environment.runtimeCommit ? ` (${run.environment.runtimeCommit.slice(0, 8)})` : ''}` : null,
    run.environment.runtimeChannel === 'preview' ? 'preview runtime' : run.environment.runtimeChannel === 'recording' ? 'as recorded elsewhere' : null].filter(Boolean).join(' · ');
  return { origin, where: where || 'hardware and runtime not recorded' };
}

function renderRuns() {
  $('site-runs-empty').hidden = site.runs.length > 0;
  $('site-runs-table').hidden = site.runs.length === 0;
  $('site-runs-table').tBodies[0].replaceChildren(...site.runs.map((run) => {
    const { origin, where } = describeRun(run);
    // Every tier this page records with adds measurement work; only the benchmark tier does not.
    const measured = run.timing.representative ? 'Speed measurement' : 'Instrumented: its timings are diagnostic, not speed measurements';
    return h('tr', { data: { run: run.id, kind: run.kind } },
      h('td', {}, h('code', {}, short(run)), h('div', { className: 'demo-note' }, origin)),
      h('td', {}, run.outputText ? `${run.outputText.slice(0, 90)}${run.outputText.length > 90 ? '…' : ''}` : '(no text)', h('div', { className: 'demo-note' }, `${run.tokens.length} tokens · ${run.model.modelId ?? 'model not recorded'}`)),
      h('td', {}, modeBadge(modeOf(run)), h('div', {}, where), h('div', { className: 'demo-note' }, `${run.observation.policyId ?? 'tier not recorded'} · ${measured}`)),
      h('td', {}, describeCaptures(run).map((line) => h('div', { className: 'demo-note' }, line)),
        run.activityRecording
          ? [h('div', { className: 'demo-note' }, 'Activity grids: held for this run. "Save with grids" keeps them in the file.'), run.id === site.currentId ? null : h('button', { className: 'btn btn-small', type: 'button', data: { action: 'grids' }, on: { click: () => showGrids(run) } }, 'Show its grids')]
          : h('div', { className: 'demo-note' }, run.recordingReleased ? `Activity grids: let go. Only the ${KEPT_RECORDINGS} most recent answers keep theirs; save a run to keep its grids.` : 'Activity grids: not kept with this run.')),
      h('td', {}, h('button', { className: 'btn btn-small', type: 'button', data: { action: 'save' }, on: { click: () => save(run) } }, 'Save'),
        run.activityRecording ? h('button', { className: 'btn btn-small', type: 'button', data: { action: 'save-grids' }, title: 'Larger: adds what the activity grids need, compressed', on: { click: () => save(run, { grids: true }) } }, 'Save with grids') : null),
    );
  }));
  cardTable($('site-runs-table'));
  // Which two runs to compare.
  const label = (run) => `${short(run)} · ${describeRun(run).origin.slice(0, 44)} · ${run.tokens.length} tokens`;
  const fill = (select, chosen, exclude) => {
    select.replaceChildren(h('option', { value: '' }, 'none'), ...site.runs.filter((run) => run.id !== exclude).map((run) => h('option', { value: run.id, selected: run.id === chosen }, label(run))));
    select.value = chosen && chosen !== exclude ? chosen : '';
  };
  $('site-pick').hidden = site.runs.length < 2;
  fill($('site-first'), site.firstId, null);
  fill($('site-second'), site.secondId, site.firstId);
}

function renderComparison() {
  const a = site.runs.find((run) => run.id === site.firstId);
  const b = site.runs.find((run) => run.id === site.secondId);
  const box = $('site-compare');
  box.hidden = !a || !b;
  if (!a || !b) return;
  const tolerance = Number($('site-tolerance').value);
  const view = describeComparison(a, b, { tolerance: Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 1e-3 });
  $('site-compare-title').textContent = `Run ${short(a)} compared with run ${short(b)}`;
  $('site-compare-verdict').textContent = view.verdict;
  // RD's status row: dashed when the two runs cannot be compared, solid when nothing differs.
  $('site-compare-verdict-row').className = !view.comparable ? 'status-row warn' : view.verdict === 'No difference observed.' ? 'status-row ready' : 'status-row';
  $('site-compare-blockers').replaceChildren(...view.blockers.map((text) => h('li', {}, text)));
  $('site-compare-circumstances').replaceChildren(...view.circumstances.map((row) => h('li', {}, `${row.field}: ${row.a} in the first, ${row.b} in the second.`)));
  $('site-compare-sampling').textContent = view.sampling;
  $('site-compare-tokens').textContent = view.tokens;
  $('site-compare-first').textContent = view.first;
  $('site-compare-note').textContent = view.note;
  $('site-compare-grid-wrap').hidden = !view.grid;
  if (!view.grid) { $('site-compare-grid').replaceChildren(); return; }
  const chosen = selection.get();
  const inspect = (column, row, cell) => {
    selection.select({ position: column.position, layer: row.layer });
    openInspector({
      title: `Layer ${row.layer + 1} at ${column.title}`,
      value: cell.value === 0 ? 'identical' : `${cell.value.toExponential(3)} relative difference`,
      provenance: 'derived',
      rows: [['Rule', 'distance between the two runs\' layer outputs, divided by the larger of their sizes']],
      source: `layer outputs recorded by ${a.observation.policyId ?? 'an unrecorded tier'} and ${b.observation.policyId ?? 'an unrecorded tier'}`,
      precision: [a.environment.activationDtype, b.environment.activationDtype].map((dtype) => dtype ?? 'not recorded').join(' and '),
      device: `${whereRan(a)} and ${whereRan(b)}`,
    });
  };
  $('site-compare-grid').replaceChildren(
    h('tr', {}, h('th', {}, ''), ...view.grid.columns.map((column) => h('th', { title: column.title, attrs: column.position === chosen.position ? { 'aria-current': 'true' } : {} }, column.label))),
    ...view.grid.rows.map((row) => h('tr', { attrs: row.layer === chosen.layer ? { 'aria-current': 'true' } : {} }, h('th', {}, row.label), ...row.cells.map((cell, c) => (cell.recorded
      ? h('td', { className: cell.first ? 'site-first-difference' : '', title: `${cell.title}. Select for the exact value.`, style: `--site-strength: ${cell.strength.toFixed(2)}`,
        attrs: view.grid.columns[c].position === chosen.position && row.layer === chosen.layer ? { 'aria-selected': 'true' } : {}, on: { click: () => inspect(view.grid.columns[c], row, cell) } })
      : h('td', { className: 'site-not-recorded', title: cell.title }))))),
  );
}

function render() {
  if (!$('site-runs')) return;
  renderRuns();
  renderComparison();
  const selected = site.runs.find((run) => run.id === site.firstId);
  $('site-journey-box').hidden = !selected;
  if (selected) renderJourney({ run: selected, selection });
  $('site-problems').textContent = site.problems.join(' ');
}

function mount() {
  // The same links every page of this site carries, in front of the demo's own.
  mountNav('ask', site.flags, site.search);
  const runtime = site.runtime;
  document.querySelector('main.demo-sections')?.append(h('section', { id: 'site-runs', className: 'demo-section', attrs: { 'aria-labelledby': 'site-runs-heading' } },
    h('header', { className: 'demo-section-head sr-only' }, h('h2', { id: 'site-runs-heading' }, 'Runs')),
    h('details', { className: 'demo-disclosure', open: true },
      h('summary', {}, 'Runs'),
      h('div', { className: 'demo-disclosure-body' },
        h('p', { className: 'demo-note' }, 'Each answer, branch and opened recording is a run. Runs are files; nothing is stored or sent.'),
        h('p', { id: 'site-mode-note', className: 'demo-note' },
          `Runtime: ${runtime ? describeRuntime(runtime) : 'not identified'}. Recorded with inspection, so timings are diagnostic. For speed use `,
          h('a', { href: pageHref('run', site.flags, site.search) }, 'Benchmark'), '.'),
        runtime?.preview ? h('p', { id: 'site-runtime-notice', className: 'status-row warn', attrs: { role: 'status' } }, `Preview runtime. ${runtime.notice}`) : null,
        h('p', { id: 'site-runs-empty', className: 'demo-note' }, 'No runs yet. Send a message, or open a saved run.'),
        h('div', { className: 'site-scroll' }, h('table', { id: 'site-runs-table', hidden: true },
          h('thead', {}, h('tr', {}, h('th', { data: { card: 'title' } }, 'Run'), h('th', {}, 'Answer'), h('th', {}, 'Where and how'), h('th', {}, 'Recorded and left out'), h('th', { data: { card: 'plain' } }, h('span', { className: 'sr-only' }, 'Save')))),
          h('tbody', {}))),
        h('div', { id: 'site-pick', className: 'demo-controls', hidden: true },
          h('label', { className: 'demo-inline-field' }, 'Compare ', h('select', { id: 'site-first', on: { change: (event) => { site.firstId = event.target.value || null; if (site.secondId === site.firstId) site.secondId = null; render(); } } })),
          h('label', { className: 'demo-inline-field' }, ' with ', h('select', { id: 'site-second', on: { change: (event) => { site.secondId = event.target.value || null; render(); } } }))),
        // The file input is hidden; its button opens it, as the demo's file buttons do.
        h('div', { className: 'demo-controls' },
          h('button', { id: 'site-open-button', className: 'btn', type: 'button', on: { click: () => $('site-open').click() } }, 'Open saved runs'),
          h('input', { id: 'site-open', type: 'file', accept: 'application/json,.json,application/gzip,.gz', multiple: true, hidden: true, on: { change: (event) => openFiles([...event.target.files]) } }),
          h('span', { id: 'site-open-status', className: 'demo-note', attrs: { role: 'status' } })),
        h('details', { id: 'site-journey-box', className: 'demo-disclosure', hidden: true },
          h('summary', {}, 'Layer journey of the selected token'),
          h('div', { id: 'journey', className: 'demo-disclosure-body' })),
        h('p', { id: 'site-problems', className: 'demo-note', attrs: { role: 'status' } }),
        h('div', { id: 'site-compare', hidden: true },
          h('h3', { id: 'site-compare-title', className: 'type-label' }),
          h('div', { id: 'site-compare-verdict-row', className: 'status-row' }, h('div', { className: 'status-meta' }, h('span', { id: 'site-compare-verdict', className: 'status-label' }))),
          h('ul', { id: 'site-compare-blockers', className: 'site-list' }),
          h('ul', { id: 'site-compare-circumstances', className: 'site-list demo-note' }),
          h('p', { id: 'site-compare-sampling', className: 'demo-note' }),
          h('p', { id: 'site-compare-tokens' }),
          h('p', { id: 'site-compare-first' }),
          h('div', { id: 'site-compare-grid-wrap', hidden: true },
            h('div', { className: 'demo-controls' }, h('label', { className: 'demo-inline-field' }, 'Call it a difference above ', h('input', { id: 'site-tolerance', type: 'number', min: '0', step: 'any', value: '0.001', on: { input: renderComparison } }), ' relative')),
            h('p', { className: 'demo-note' }, 'Each cell is one layer at one token position: how far apart the two runs\' layer outputs are, relative to their size. The outlined cell is the first observed difference. It shows where the runs first part, not why.'),
            h('div', { className: 'site-scroll' }, h('table', { className: 'site-grid' }, h('tbody', { id: 'site-compare-grid' })))),
          h('p', { id: 'site-compare-note', className: 'demo-note' }),
          h('p', {}, h('button', { className: 'btn', type: 'button', on: { click: () => { const run = site.runs.find((item) => item.id === site.firstId); if (run) { give('run', JSON.parse(serializeRun(run))); location.href = pageHref('explore', site.flags, site.search); } } } }, 'Open the first run on the Explore page')))))));
  render();
}

// Keeps the page's files for use without a network. Only on the hosted-runtime
// page: the preview runtime's files are not among those kept.
async function installOfflineWorker() {
  if (!globalThis.isSecureContext || !('serviceWorker' in navigator) || site.runtime?.preview) return;
  try { await navigator.serviceWorker.register(new URL('./sw.js', import.meta.url), { scope: './' }); }
  catch (error) { site.problems.push(`Offline use is not available: ${error.message}`); render(); }
}

async function start() {
  try { site.flags = await loadFlags(); } catch (error) { site.problems.push(`The site's switches could not be read: ${error.message}`); }
  try { site.runtime = await pageRuntime(); } catch (error) { site.problems.push(error.message); }
  mount();
  watchDemo();
  installOfflineWorker();
}

start();
