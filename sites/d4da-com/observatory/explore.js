// The run explorer page. Viewing, opening and comparing runs uses only the
// shared-run functions, so it works without a GPU. Recording and continuing a
// run load the Doppler runtime and need one.

import { loadFlags } from './flags.js';
import { describeDevice } from './run.js';
import { take } from './handoff.js';
import { MODES, cardTable, modeBadge, modeOf, mountNav, readSavedText } from './site.js';
import { describeRuntime, loadRuntimeChoice, runtimeSwitch } from './runtimes.js';
import { answerIndex, choiceVectors, createRun, forkRequest, sequencePosition, serializeRun, validateRun } from './shared-run.js';
import { createSelection } from './selection.js';
import { $, h, ms, percent, visible, where } from './viz/dom.js';
import { renderForest } from './views/forest.js';
import { renderFaultline } from './views/faultline.js';
import { renderConcertina } from './views/concertina.js';
import { renderJourney } from './views/journey.js';
import { renderGearbox } from './views/gearbox.js';
import { renderAttention } from './views/attention.js';
import { renderMemory } from './views/memory.js';
import { renderAtlas } from './views/atlas.js';
import { assertRunModel, validateProjection } from './projection-contract.js';

// Which run, compared run, token position and layer are being looked at. Every
// view reads this and writes to it; none of them knows about another.
const selection = createSelection();

const state = {
  runs: [],
  selection,
  projections: new Map(), // `${run id}:${answer index}` -> { state, rows, reason }
  device: null,
  choice: null, // which of this site's runtimes this visit uses
  runtime: null, // { dr, version, commit, channel, selection } once loaded
  model: null,
  busy: false,
};

const shown = () => state.runs.find((run) => run.id === selection.get().runId) ?? null;
const other = () => state.runs.find((run) => run.id === selection.get().compareRunId) ?? null;
const showRun = (runId) => selection.select({ runId });

function setBusy(busy, status = '') {
  state.busy = busy;
  $('record').disabled = busy;
  $('record-status').textContent = status;
  render();
}

// ---------------------------------------------------------------- recording

async function loadRuntime() {
  const choice = state.choice;
  const module = await import(choice.moduleUrl);
  const dr = module.dr ?? module.doppler;
  const commit = choice.release?.sourceCommit ?? null;
  const details = (await dr.listModelDetails()).filter((entry) => entry?.modes?.includes('text') && entry?.classification?.tasks?.includes('generation'));
  let stored = new Set();
  try { stored = new Set((await dr.listPersistentModels()).map((entry) => entry.modelId)); } catch { /* unknown is shown as not saved */ }
  $('model').replaceChildren(...details.map((entry) => h('option', { value: entry.modelId },
    `${entry.label ?? entry.modelId}${stored.has(entry.modelId) ? ' · saved in this browser' : entry.sizeBytes ? ` · ${(entry.sizeBytes / 1e6).toFixed(0)} MB download` : ''}`)));
  const saved = details.find((entry) => stored.has(entry.modelId));
  if (saved) $('model').value = saved.modelId;
  state.runtime = { dr, version: module.DOPPLER_VERSION ?? null, commit, channel: choice.id, selection: false };
}

async function ensureModel(modelId) {
  if (state.model?.modelId === modelId) return state.model.handle;
  if (state.model) { await state.model.handle.unload?.().catch(() => {}); state.model = null; }
  const handle = await state.runtime.dr.load(modelId, {
    cache: 'opfs',
    onProgress: (event) => { $('record-status').textContent = event?.message ?? 'Loading the model…'; },
  });
  // A runtime that can record a chosen subset says so in its activity policies.
  try { state.runtime.selection = handle.inspect.listPolicies().some((policy) => policy.activationTrace?.activitySelection !== undefined); } catch { state.runtime.selection = false; }
  state.model = { modelId, handle };
  return handle;
}

// Which observation tier records what was asked for. Layer outputs together
// with GPU timing needs a runtime that can leave the other captures out.
function observationFor({ layers, timing, witnesses = false }) {
  if (witnesses) {
    if (!state.runtime.selection) throw new Error('This runtime cannot record attention, weights and memory witnesses. Use a runtime with model-activity-timing capture support.');
    return { policyId: 'demo/model-activity-timing' };
  }
  if (layers && timing) {
    if (!state.runtime.selection) throw new Error('This Doppler runtime cannot record layer outputs and GPU step timing in the same run. Choose one.');
    return { policyId: 'demo/model-activity-timing', capture: { roles: [] } };
  }
  if (layers) return { policyId: 'demo/activation-grid' };
  if (timing) return { policyId: 'demo/deep-xray' };
  return { policyId: 'demo/guided-quality' };
}

async function inspect(handle, prompt, options, parent = null) {
  const receipt = await handle.inspect.generate(prompt, { topKSize: 8, ...options });
  return createRun({
    receipt,
    prompt,
    parent,
    environment: { runtimeVersion: state.runtime.version, runtimeCommit: state.runtime.commit, runtimeChannel: state.runtime.channel, userAgent: navigator.userAgent },
  });
}

async function recordWith(modelId, prompt, maxTokens, captures) {
  setBusy(true, 'Loading the model…');
  try {
    const handle = await ensureModel(modelId);
    const observation = observationFor(captures);
    $('record-status').textContent = 'Running…';
    // Deterministic, so the same prompt gives the same run and two runs can be compared.
    const run = await inspect(handle, prompt, { ...observation, generation: { temperature: 0, topK: 1, topP: 1, repetitionPenalty: 1, presencePenalty: 0, maxTokens, useChatTemplate: true } });
    addRun(run, { show: true });
    setBusy(false, `Recorded ${run.tokens.length} tokens.`);
  } catch (error) {
    setBusy(false, `Could not record: ${error.message}`);
  }
}

function record() {
  const prompt = $('prompt').value.trim();
  const maxTokens = Number($('max-tokens').value);
  if (!prompt) { $('record-status').textContent = 'Write a prompt first.'; return; }
  if (!Number.isInteger(maxTokens) || maxTokens < 2 || maxTokens > 256) { $('record-status').textContent = 'Answer length must be between 2 and 256 tokens.'; return; }
  return recordWith($('model').value, prompt, maxTokens, { layers: $('with-layers').checked, timing: $('with-timing').checked, witnesses: $('with-witnesses').checked });
}

// Asks the runtime to project every layer's output, at the position where an
// answer token was chosen, through the model's own final normalization and
// output weights. Only the model files that recorded the run can do that.
function projectUnavailable(run) {
  if (state.busy) return 'A run is in progress.';
  if (!state.runtime) return state.device?.webgpu === 'available' ? 'The Doppler runtime did not load.' : 'Projecting needs the model on a GPU, which this browser does not provide.';
  if (!run.model.modelId) return 'This run did not keep which model produced it.';
  return '';
}

async function project(run, index) {
  const key = `${run.id}:${index}`;
  const chosen = choiceVectors(run, index);
  if (!chosen) return;
  state.projections.set(key, { state: 'running' });
  setBusy(true, 'Loading the model to project the layers…');
  try {
    const handle = await ensureModel(run.model.modelId);
    assertRunModel(run, handle.manifestHash);
    if (typeof handle.inspect.projectLayerOutputs !== 'function') throw new Error('this Doppler runtime cannot project layer outputs; a newer one can');
    const result = await handle.inspect.projectLayerOutputs({ vectors: chosen.vectors.map((vector) => Float32Array.from(vector)), topK: 3 });
    validateProjection(result, chosen.vectors.length);
    state.projections.set(key, { state: 'done', rows: result.rows });
    setBusy(false, 'Projected the layers.');
  } catch (error) {
    state.projections.set(key, { state: 'failed', reason: `Could not project: ${error.message}.` });
    setBusy(false, '');
  }
}

// A gap offers this: the same prompt and model again, keeping what the run
// already recorded and adding what it lacked. The result is a new run.
function recordAgain(run, { timing = false, layers = false }) {
  if (!run.model.modelId || !run.prompt) { $('record-status').textContent = 'This run did not keep its model or prompt, so it cannot be recorded again.'; return; }
  return recordWith(run.model.modelId, run.prompt, run.sampling?.maxTokens ?? run.tokens.length, { layers: layers || Boolean(run.layerOutputs), timing: timing || Boolean(run.timing.gpu) });
}

async function branch(run, index, tokenId) {
  let request;
  try { request = forkRequest(run, index, tokenId); } catch (error) { $('token-note').textContent = error.message; return; }
  setBusy(true, 'Continuing from the chosen token…');
  try {
    const handle = await ensureModel(run.model.modelId);
    assertRunModel(run, handle.manifestHash);
    const selection = run.observation.captureSelection;
    const child = await inspect(handle, run.prompt, {
      policyId: run.observation.policyId,
      ...(selection ? { capture: { roles: selection.roles, layers: selection.layers, tokens: selection.tokens } } : {}),
      inputTokenIds: request.inputTokenIds,
      generation: request.generation,
    }, request.parent);
    // A branch only belongs to its trunk if the same model files produced it.
    if (child.model.manifestHash !== run.model.manifestHash) throw new Error('the model files loaded now are not the ones this run used');
    addRun(child, { show: false });
    setBusy(false, `Continued for ${child.tokens.length} tokens.`);
  } catch (error) {
    setBusy(false, `Could not continue: ${error.message}`);
  }
}

// ------------------------------------------------------------------- runs

function addRun(run, { show }) {
  if (!state.runs.some((existing) => existing.id === run.id)) state.runs.push(run);
  if (show || !selection.get().runId) selection.select({ runId: run.id });
  render();
}

function save(run) {
  const link = h('a', { href: URL.createObjectURL(new Blob([serializeRun(run)], { type: 'application/json' })), download: `doppler-${run.id}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function openFiles(files) {
  const problems = [];
  let opened = 0;
  for (const file of files) {
    try {
      const run = validateRun(JSON.parse(await readSavedText(file)));
      addRun(run, { show: opened === 0 && !selection.get().runId });
      opened++;
    } catch (error) {
      problems.push(`${file.name}: ${error instanceof SyntaxError ? 'This file is not JSON.' : error.message}`);
    }
  }
  $('open-status').textContent = [opened ? `Opened ${opened} run${opened === 1 ? '' : 's'}.` : '', ...problems].filter(Boolean).join(' ');
  $('open').value = '';
}

// ---------------------------------------------------------------- rendering

function renderRuns() {
  $('runs-empty').hidden = state.runs.length > 0;
  $('runs').hidden = state.runs.length === 0;
  $('runs-scroll').hidden = state.runs.length === 0;
  $('runs').tBodies[0].replaceChildren(...state.runs.map((run) => {
    const has = [run.tokens.some((t) => t.candidates) ? 'alternatives' : null, run.layerOutputs ? 'layer outputs' : null, run.timing.gpu ? 'GPU timing' : null, run.activityRecording ? 'activity grids (shown on the front page)' : null].filter(Boolean).join(', ') || 'answer only';
    const parent = run.parent ? state.runs.find((candidate) => candidate.id === run.parent.runId) : null;
    const origin = run.parent ? `branch of ${parent ? parent.id.slice(4, 10) : 'a run that is not open'} at token ${run.parent.index + 1}` : 'recorded';
    const chosen = selection.get();
    const isShown = run.id === chosen.runId;
    return h('tr', { data: { run: run.id } },
      h('td', {}, h('button', { className: 'btn btn-small', type: 'button', ariaPressed: String(isShown), ariaLabel: `Show run ${run.id.slice(4, 10)}`, data: { action: 'show' }, on: { click: () => showRun(run.id) } }, isShown ? 'Shown' : 'Show')),
      h('td', {}, h('input', { type: 'checkbox', checked: run.id === chosen.compareRunId, disabled: isShown, ariaLabel: `Compare with run ${run.id.slice(4, 10)}`, on: { change: (event) => selection.select({ compareRunId: event.target.checked ? run.id : null }) } })),
      h('td', {}, h('code', {}, run.id.slice(4, 10)), ` · ${run.tokens.length} tokens · ${origin}`, h('span', { className: 'demo-note' }, `${run.model.modelId ?? 'model not recorded'} · ${run.createdAt.replace('T', ' ').slice(0, 19)} UTC`)),
      // How the run was made is on every row: a speed measurement or an instrumented recording.
      h('td', {}, modeBadge(modeOf(run)), h('span', { className: 'demo-note' }, where(run))),
      h('td', {}, has),
      h('td', {}, h('button', { className: 'btn btn-small', type: 'button', on: { click: () => save(run) } }, 'Save')),
    );
  }));
  cardTable($('runs'));
}

function renderRun() {
  const run = shown();
  $('run-view').hidden = !run;
  if (!run) return;
  const sampling = run.sampling ?? {};
  $('run-title').textContent = `Run ${run.id.slice(4, 10)}`;
  const mode = modeOf(run);
  $('run-mode').replaceChildren(modeBadge(mode), h('span', { className: 'demo-note' }, MODES[mode].what));
  const facts = [
    ['Prompt', run.prompt || 'not recorded'],
    ['Model', `${run.model.modelId ?? 'not recorded'}${run.model.manifestHash ? ` · files ${run.model.manifestHash.slice(7, 19)}…` : ''}`],
    ['Sampling', `temperature ${sampling.temperature ?? '?'}, top-k ${sampling.topK ?? '?'}, top-p ${sampling.topP ?? '?'}, repetition penalty ${sampling.repetitionPenalty ?? '?'}, up to ${sampling.maxTokens ?? '?'} tokens`],
    ['Device', `${where(run)}${run.environment.activationDtype ? ` · ${run.environment.activationDtype} activations` : ''}`],
    ['Recorded with', `${run.observation.policyId ?? 'not recorded'}${run.timing.representative ? '' : ' · this tier adds measurement work, so its wall time is not a speed measurement'}`],
    ['Wall time', `${ms(run.timing.wallMs)} whole run · first token after ${ms(run.timing.timeToFirstTokenMs)}`],
  ];
  if (run.parent) facts.splice(1, 0, ['Branch', `Continues another run from answer token ${run.parent.index + 1}, with "${visible(run.parent.tokenText)}" put there${Number.isFinite(run.parent.probability) ? ` (the model gave it ${percent(run.parent.probability)})` : ''}.`]);
  $('run-facts').replaceChildren(...facts.flatMap(([term, value]) => [h('dt', {}, term), h('dd', {}, value)]));

  const hasProbabilities = run.tokens.some((token) => token.probability !== null);
  $('answer-key').textContent = hasProbabilities
    ? 'The line under each token shows how sure the model was of it: blue where it was sure, shading to red where it was not. Select a token to see what else it could have said.'
    : 'This run recorded the answer only, without probabilities or alternatives.';
  // The demo's own token chips: the same underline, from the same numbers.
  const picked = answerIndex(run, selection.get().position);
  const known = (token) => (token && token.probability !== null ? token.probability : null);
  $('answer').replaceChildren(...run.tokens.map((token, position) => {
    const probability = known(token);
    const near = (offset) => known(run.tokens[position + offset]) ?? probability ?? 0.5;
    const text = token.text ?? `[${token.tokenId}]`;
    const space = !text.trim();
    return h('button', {
      className: ['token-chip', space ? 'token-chip--space' : '', probability === null ? 'token-chip--unavailable' : '', token.index === picked ? 'is-selected' : ''].filter(Boolean).join(' '),
      type: 'button',
      ariaPressed: String(token.index === picked),
      title: probability === null ? `Token ${token.index + 1}` : `Token ${token.index + 1} · ${percent(probability)}`,
      style: `--token-surprisal: ${probability === null ? 0.5 : 1 - probability}; --token-gradient-start: ${1 - (near(-1) + (probability ?? 0.5)) / 2}; --token-gradient-end: ${1 - (near(1) + (probability ?? 0.5)) / 2}`,
      data: { index: token.index },
      on: { click: () => selection.select({ position: sequencePosition(run, token.index) }) },
    }, space && text.includes('\n') ? `↵${text}` : text);
  }));
  if (!run.tokens.some((token) => token.text !== null)) $('answer').append(h('p', { className: 'demo-note' }, run.outputText));

  // The views of this run. Each composes shared pieces and reads the selection.
  const canRun = Boolean(state.runtime) && !state.busy;
  const why = state.runtime ? '' : (state.device?.webgpu === 'available' ? 'The Doppler runtime did not load, so nothing can be run here.' : 'Running the model needs a GPU, which this browser does not provide. Saved runs and branches still open.');
  const context = { run, other: other(), runs: state.runs, selection, canRun, why, projections: state.projections, actions: { showRun, branch, recordAgain, project, projectUnavailable } };
  renderSelection(run);
  renderForest(context);
  renderJourney(context);
  renderConcertina(context);
  renderGearbox(context);
  renderAttention(context);
  renderMemory(context);
  renderAtlas(context);
}

// One keyboard-accessible position/layer control drives every visualization.
function renderSelection(run) {
  const chosen = selection.get();
  const length = (run.inputTokenIds?.length ?? 0) + run.tokens.length;
  const layers = run.layerOutputs?.layers ?? run.activityRecording?.trace?.geometry?.layers ?? run.activityTrace?.geometry?.layers ?? 0;
  const position = h('input', { type: 'number', min: 0, max: Math.max(0, length - 1), value: chosen.position ?? '', ariaLabel: 'Sequence position (zero based)', on: { change: (event) => {
    const value = event.target.value === '' ? null : Number(event.target.value);
    if (value === null || (Number.isInteger(value) && value >= 0 && value < length)) selection.select({ position: value });
    else event.target.value = selection.get().position ?? '';
  } } });
  const layer = h('input', { type: 'number', min: 1, max: Math.max(1, layers), disabled: !layers, value: chosen.layer === null ? '' : chosen.layer + 1, ariaLabel: 'Layer (one based)', on: { change: (event) => {
    const value = event.target.value === '' ? null : Number(event.target.value) - 1;
    if (value === null || (Number.isInteger(value) && value >= 0 && value < layers)) selection.select({ layer: value });
    else event.target.value = selection.get().layer === null ? '' : selection.get().layer + 1;
  } } });
  $('selection-controls').replaceChildren(h('label', { className: 'demo-inline-field' }, 'Sequence position ', position), h('label', { className: 'demo-inline-field' }, 'Layer ', layer),
    h('button', { type: 'button', className: 'btn btn-small', on: { click: () => selection.select({ position: null, layer: null, op: null }) } }, 'Clear selection'));
  $('selection-status').textContent = `Shared selection · ${chosen.position === null ? 'no token' : `position ${chosen.position}`} · ${chosen.layer === null ? 'all layers' : `layer ${chosen.layer + 1}`} · ${chosen.op ?? 'all operations'}. Input positions precede answer tokens; position numbers start at zero.`;
}

function render() {
  renderRuns();
  renderRun();
  renderFaultline({ run: shown(), other: other(), selection });
}

selection.subscribe(render);

// --------------------------------------------------------------------- boot

async function boot() {
  let flags;
  try { flags = await loadFlags(); } catch (error) { $('gate').hidden = false; $('gate').textContent = `This page could not start: ${error.message}`; return; }
  mountNav('explore', flags);
  if (!flags['views.experimental']?.enabled) {
    $('gate').hidden = false;
    $('gate').textContent = 'Experimental views are switched off. To preview this one, add ?preview=views.experimental to the address.';
    return;
  }
  for (const section of document.querySelectorAll('[data-gated]')) section.hidden = false;
  // The file input is hidden; its button opens it, as the demo's file buttons do.
  $('open-button').addEventListener('click', () => $('open').click());
  $('open').addEventListener('change', (event) => openFiles([...event.target.files]));
  $('tolerance').addEventListener('input', render);
  $('record').addEventListener('click', record);
  globalThis.__DOPPLER_EXPLORER__ = state;
  // A benchmark answer opened from the Run page arrives as a run, like any saved one.
  const handed = take('run');
  if (handed) {
    try { addRun(validateRun(handed), { show: true }); $('open-status').textContent = 'Opened the answer from the benchmark. It has no alternatives or layer outputs: the benchmark tier records only tokens and time.'; }
    catch (error) { $('open-status').textContent = error.message; }
  }
  render();

  state.device = await describeDevice();
  if (state.device.webgpu !== 'available') {
    $('record-form').hidden = true;
    $('record-unavailable').hidden = false;
    $('record-unavailable').textContent = state.device.webgpu === 'unavailable'
      ? 'This browser does not expose WebGPU, so it cannot record a run. Saved runs still open, and can be compared, below.'
      : 'This browser has WebGPU but returned no graphics adapter, so it cannot record a run. Saved runs still open, and can be compared, below.';
    return;
  }
  $('record').disabled = true;
  $('record-status').textContent = 'Loading the Doppler runtime…';
  try {
    state.choice = await loadRuntimeChoice(flags);
    $('runtime-name').textContent = describeRuntime(state.choice);
    const chooser = runtimeSwitch(state.choice);
    if (chooser) $('runtime-choice').replaceChildren('Use ', chooser);
    $('runtime-notice').hidden = !state.choice.preview;
    $('runtime-notice').textContent = state.choice.preview ? `Preview runtime. ${state.choice.notice}` : '';
    await loadRuntime();
    $('record').disabled = false;
    $('record-status').textContent = '';
  } catch (error) {
    $('record-status').textContent = `The Doppler runtime did not load, so this page cannot record: ${error.message}`;
  }
  render();
}

boot();

