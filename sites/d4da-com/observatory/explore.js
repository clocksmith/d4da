// The run explorer page. Viewing, opening and comparing runs uses only the
// shared-run functions, so it works without a GPU. Recording and continuing a
// run load the Doppler runtime and need one.

import { loadFlags } from './flags.js';
import { describeDevice } from './run.js';
import { take } from './handoff.js';
import { mountNav } from './site.js';
import { describeRuntime, loadRuntimeChoice, runtimeSwitch } from './runtimes.js';
import { alternatives, compareRuns, createRun, forest, forkRequest, serializeRun, stepTimings, validateRun } from './shared-run.js';

const $ = (id) => document.getElementById(id);

const state = {
  runs: [],
  shownId: null,
  otherId: null,
  tokenIndex: null,
  device: null,
  choice: null, // which of this site's runtimes this visit uses
  runtime: null, // { dr, version, commit, channel, selection } once loaded
  model: null,
  busy: false,
};

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'on') for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
    else if (key === 'data') Object.assign(node.dataset, value);
    else if (value !== null && value !== undefined && value !== false) node[key] = value;
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

const percent = (value) => (Number.isFinite(value) ? `${(value * 100).toFixed(value >= 0.1 ? 0 : value >= 0.001 ? 1 : 2)}%` : 'not recorded');
const ms = (value) => (Number.isFinite(value) ? `${value.toFixed(value < 10 ? 2 : 1)} ms` : 'not measured');
const shown = () => state.runs.find((run) => run.id === state.shownId) ?? null;
const other = () => state.runs.find((run) => run.id === state.otherId) ?? null;
const visible = (text) => (text === null ? '(text not recorded)' : text === '' ? '(empty)' : text.replace(/\n/g, '⏎'));
const where = (run) => [[run.environment.adapter?.vendor, run.environment.adapter?.architecture].filter(Boolean).join(' '), run.environment.runtimeVersion ? `Doppler ${run.environment.runtimeVersion}${run.environment.runtimeChannel === 'preview' ? ' preview' : ''}` : null].filter(Boolean).join(' · ') || 'not recorded';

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
function observationFor({ layers, timing }) {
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

async function record() {
  const prompt = $('prompt').value.trim();
  const maxTokens = Number($('max-tokens').value);
  if (!prompt) { $('record-status').textContent = 'Write a prompt first.'; return; }
  if (!Number.isInteger(maxTokens) || maxTokens < 2 || maxTokens > 256) { $('record-status').textContent = 'Answer length must be between 2 and 256 tokens.'; return; }
  setBusy(true, 'Loading the model…');
  try {
    const handle = await ensureModel($('model').value);
    const observation = observationFor({ layers: $('with-layers').checked, timing: $('with-timing').checked });
    $('record-status').textContent = 'Running…';
    // Deterministic, so the same prompt gives the same run and two runs can be compared.
    const run = await inspect(handle, prompt, { ...observation, generation: { temperature: 0, topK: 1, topP: 1, repetitionPenalty: 1, presencePenalty: 0, maxTokens, useChatTemplate: true } });
    addRun(run, { show: true });
    setBusy(false, `Recorded ${run.tokens.length} tokens.`);
  } catch (error) {
    setBusy(false, `Could not record: ${error.message}`);
  }
}

async function branch(run, index, tokenId) {
  let request;
  try { request = forkRequest(run, index, tokenId); } catch (error) { $('token-note').textContent = error.message; return; }
  setBusy(true, 'Continuing from the chosen token…');
  try {
    const handle = await ensureModel(run.model.modelId);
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
  if (show || !state.shownId) { state.shownId = run.id; state.tokenIndex = null; }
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
      const run = validateRun(JSON.parse(await file.text()));
      addRun(run, { show: opened === 0 && !state.shownId });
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
  $('runs').tBodies[0].replaceChildren(...state.runs.map((run) => {
    const has = [run.tokens.some((t) => t.candidates) ? 'alternatives' : null, run.layerOutputs ? 'layer outputs' : null, run.timing.gpu ? 'GPU timing' : null].filter(Boolean).join(', ') || 'answer only';
    const parent = run.parent ? state.runs.find((candidate) => candidate.id === run.parent.runId) : null;
    const origin = run.parent ? `branch of ${parent ? parent.id.slice(4, 10) : 'a run that is not open'} at token ${run.parent.index + 1}` : 'recorded';
    return h('tr', {},
      h('td', {}, h('input', { type: 'radio', name: 'shown', checked: run.id === state.shownId, ariaLabel: `Show ${run.id}`, on: { change: () => { state.shownId = run.id; state.tokenIndex = null; if (state.otherId === run.id) state.otherId = null; render(); } } })),
      h('td', {}, h('input', { type: 'checkbox', checked: run.id === state.otherId, disabled: run.id === state.shownId, ariaLabel: `Compare with ${run.id}`, on: { change: (event) => { state.otherId = event.target.checked ? run.id : null; render(); } } })),
      h('td', {}, h('code', {}, run.id.slice(4, 10)), ` · ${run.tokens.length} tokens · ${origin}`, h('br'), h('span', { className: 'muted' }, `${run.model.modelId ?? 'model not recorded'} · ${run.createdAt.replace('T', ' ').slice(0, 19)} UTC`)),
      h('td', {}, where(run)),
      h('td', {}, has),
      h('td', {}, h('button', { className: 'secondary small', on: { click: () => save(run) } }, 'Save')),
    );
  }));
}

function renderRun() {
  const run = shown();
  $('run-view').hidden = !run;
  if (!run) return;
  const sampling = run.sampling ?? {};
  $('run-title').textContent = `Run ${run.id.slice(4, 10)}`;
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
    ? 'Shading shows how sure the model was of each token: green for 90% or more, yellow for 50–90%, red below 50%. Select a token to see what else it could have said.'
    : 'This run recorded the answer only, without probabilities or alternatives.';
  $('answer').replaceChildren(...run.tokens.map((token) => h('button', {
    className: 'token',
    type: 'button',
    ariaPressed: String(token.index === state.tokenIndex),
    title: token.probability === null ? `Token ${token.index + 1}` : `Token ${token.index + 1} · ${percent(token.probability)}`,
    data: { sure: token.probability === null ? 'unknown' : token.probability >= 0.9 ? 'sure' : token.probability >= 0.5 ? 'likely' : 'unsure', index: token.index },
    on: { click: () => { state.tokenIndex = token.index; render(); } },
  }, token.text ?? `[${token.tokenId}]`)));
  if (!run.tokens.some((token) => token.text !== null)) $('answer').append(h('p', { className: 'muted' }, run.outputText));

  renderTokenPanel(run);
  renderForest(run);
  renderTiming(run);
}

function renderTokenPanel(run) {
  const index = state.tokenIndex;
  const view = index === null ? null : alternatives(run, index, state.runs);
  $('token-panel').hidden = index === null;
  if (index === null) return;
  const token = run.tokens[index];
  $('token-title').textContent = `At answer token ${index + 1}: "${visible(token.text)}"`;
  $('token-note').textContent = '';
  const body = $('candidates').tBodies[0];
  if (!view) { body.replaceChildren(); $('token-note').textContent = 'This run did not record alternatives for its tokens.'; return; }
  const canRun = Boolean(state.runtime) && !state.busy;
  const why = state.runtime ? '' : (state.device?.webgpu === 'available' ? 'The Doppler runtime did not load, so a branch cannot be run here.' : 'Continuing from a different token needs a GPU, which this browser does not provide. Saved branches still open.');
  body.replaceChildren(...view.candidates.map((candidate) => h('tr', {},
    h('td', {}, h('code', {}, visible(candidate.text))),
    h('td', { className: 'num' }, percent(candidate.probability)),
    h('td', {}, h('span', { className: 'bar', style: `width: ${Math.max(1, Math.round(candidate.probability * 160))}px` })),
    h('td', {}, candidate.state === 'taken' ? 'taken by this run'
      : candidate.state === 'run' ? h('button', { className: 'secondary small', on: { click: () => { state.shownId = candidate.branchRunId; state.tokenIndex = null; render(); } } }, 'Show this branch')
        : h('button', { className: 'small', disabled: !canRun, title: why, on: { click: () => branch(run, index, candidate.tokenId) } }, 'Continue from here')),
  )), h('tr', {},
    h('td', { className: 'muted' }, `every other token (${view.candidates.length} are listed)`),
    h('td', { className: 'num muted' }, percent(view.unlistedProbability)),
    h('td', {}, h('span', { className: 'bar', style: `width: ${Math.max(1, Math.round(view.unlistedProbability * 160))}px` })),
    h('td', { className: 'muted' }, 'not listed, so not available to continue from'),
  ));
  const notRun = view.candidates.filter((candidate) => candidate.state === 'not-run').length;
  $('token-note').textContent = [notRun ? `${notRun} listed alternative${notRun === 1 ? ' has' : 's have'} not been run: what would follow is unknown until it is.` : '', why].filter(Boolean).join(' ');
}

function renderForest(run) {
  // Show the whole tree this run belongs to, from its root.
  let root = run;
  for (let parent; root.parent && (parent = state.runs.find((candidate) => candidate.id === root.parent.runId)); root = parent);
  const draw = (node) => h('li', {},
    node.run.parent ? h('span', { className: 'muted' }, `at token ${node.run.parent.index + 1}, "${visible(node.run.parent.tokenText)}"${Number.isFinite(node.run.parent.probability) ? ` (${percent(node.run.parent.probability)})` : ''} instead: `) : null,
    node.run.id === run.id ? h('strong', {}, node.run.outputText || '(no text)') : h('a', { href: '#', on: { click: (event) => { event.preventDefault(); state.shownId = node.run.id; state.tokenIndex = null; render(); } } }, node.run.outputText || '(no text)'),
    node.branches.length ? h('ul', { className: 'forest' }, ...node.branches.map(draw)) : null,
  );
  const tree = forest(root, state.runs);
  $('forest').replaceChildren(draw(tree));
  $('forest-note').textContent = root.parent
    ? 'This run continues a run that is not open here, so the tree starts at this branch.'
    : tree.branches.length ? 'Each branch replays the exact tokens before its fork, puts a different token there, and lets the model continue.'
      : 'No branches yet. Select a token in the answer and continue from one of its alternatives.';
}

function renderTiming(run) {
  const timing = stepTimings(run);
  $('timing').hidden = !timing.available;
  $('kernels').hidden = !timing.available;
  if (!timing.available) { $('timing-note').textContent = timing.reason; return; }
  const total = timing.steps.reduce((sum, step) => sum + step.totalMs, 0);
  const longest = Math.max(...timing.steps.map((step) => step.totalMs));
  $('timing-note').textContent = `GPU time measured for ${timing.steps.length} decode steps: ${ms(total)} in all`
    + `${Number.isFinite(timing.decodeWallMs) ? `, inside ${ms(timing.decodeWallMs)} of wall time for decoding` : ''}. `
    + `Reading the prompt: ${timing.prefillGpuMs === null ? 'not measured on the GPU by this runtime' : ms(timing.prefillGpuMs)}. Timing itself adds work, so these are not benchmark numbers.`;
  $('timing').tBodies[0].replaceChildren(...timing.steps.map((step) => h('tr', {},
    h('td', {}, String(step.step)),
    h('td', {}, h('code', {}, visible(step.tokenText))),
    h('td', { className: 'num' }, ms(step.totalMs)),
    h('td', {}, h('span', { className: 'bar', style: `width: ${Math.max(1, Math.round(step.totalMs / longest * 220))}px` })),
  )));
  $('kernels').tBodies[0].replaceChildren(...timing.kernels.slice(0, 12).map((kernel) => h('tr', {},
    h('td', {}, h('code', {}, kernel.name)),
    h('td', { className: 'num' }, ms(kernel.ms)),
    h('td', { className: 'num' }, percent(kernel.ms / total)),
  )));
}

function renderCompare() {
  const a = shown();
  const b = other();
  $('compare-view').hidden = !a || !b;
  if (!a || !b) return;
  const tolerance = Number($('tolerance').value);
  const result = compareRuns(a, b, { tolerance: Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 1e-3 });
  $('compare-title').textContent = `Compare run ${a.id.slice(4, 10)} with run ${b.id.slice(4, 10)}`;
  $('compare-blockers').replaceChildren(...result.blockers.map((text) => h('li', {}, text)));
  $('circumstances').hidden = result.circumstances.length === 0;
  const text = (value) => (value === null ? 'not recorded' : typeof value === 'object' ? Object.values(value).filter(Boolean).join(' ') : String(value));
  $('circumstances').tBodies[0].replaceChildren(...result.circumstances.map((row) => h('tr', {}, h('td', {}, row.field), h('td', {}, text(row.a)), h('td', {}, text(row.b)))));
  $('compare-layers').hidden = true;
  $('compare-layers-note').textContent = '';
  $('compare-tokens').textContent = '';
  if (!result.comparable) {
    $('compare-verdict').textContent = 'These two runs are not the same question, so they cannot be compared.';
    return;
  }
  const { tokens, layers } = result;
  $('compare-verdict').textContent = tokens.firstDifference === null && !layers?.firstAboveTolerance
    ? 'No difference observed.'
    : 'The runs differ.';
  $('compare-tokens').textContent = tokens.firstDifference === null
    ? `Both runs produced the same ${tokens.lengths[0]} tokens.`
    : `The answers first differ at token ${tokens.firstDifference + 1}: "${visible(tokens.a?.text ?? null)}" (${percent(tokens.a?.probability ?? null)}) in the shown run, "${visible(tokens.b?.text ?? null)}" (${percent(tokens.b?.probability ?? null)}) in the other.`;
  if (!layers) { $('compare-layers-note').textContent = result.layersUnavailable; return; }
  $('compare-layers').hidden = false;
  const first = layers.firstAboveTolerance;
  const promptLength = a.inputTokenIds.length;
  const place = (position) => (position < promptLength ? `input token ${position + 1}` : `answer token ${position - promptLength + 1}`);
  $('compare-first').textContent = first
    ? `First observed difference: layer ${first.layer + 1} at ${place(first.position)}, ${first.relative.toExponential(1)} relative.`
    : layers.firstNonzero
      ? `Nothing above ${layers.tolerance}. The first difference of any size is at layer ${layers.firstNonzero.layer + 1}, ${place(layers.firstNonzero.position)}: ${layers.firstNonzero.relative.toExponential(1)} relative.`
      : 'Every compared layer output is identical.';
  $('compare-layers-note').textContent = `${layers.positions.length} token positions × ${layers.layerCount} layers compared`
    + `${tokens.firstDifference === null ? '' : ', up to the last position where both runs were given the same tokens'}`
    + `${layers.unrecorded ? `; ${layers.unrecorded} cells were not recorded in one of the runs and are hatched` : ''}.`;
  const heatRows = [h('tr', {}, h('th', {}, ''), ...layers.positions.map((position) => h('th', { title: place(position) }, position < promptLength ? `i${position + 1}` : `a${position - promptLength + 1}`)))];
  for (let layer = 0; layer < layers.layerCount; layer++) {
    heatRows.push(h('tr', {}, h('th', {}, `layer ${layer + 1}`), ...layers.positions.map((position, p) => {
      const value = layers.relative[p][layer];
      if (value === null) return h('td', { className: 'none', title: `${place(position)}, layer ${layer + 1}: not recorded` });
      // Log scale from 1e-7 (faint) to 1 (solid): differences span many orders of magnitude.
      const strength = value <= 0 ? 0 : Math.min(1, Math.max(0.06, (Math.log10(value) + 7) / 7));
      return h('td', {
        className: first && first.position === position && first.layer === layer ? 'first' : '',
        style: `background: rgba(var(--heat), ${strength.toFixed(2)})`,
        title: `${place(position)}, layer ${layer + 1}: ${value === 0 ? 'identical' : `${value.toExponential(1)} relative`}`,
      });
    })));
  }
  $('heat').tBodies[0].replaceChildren(...heatRows);
}

function render() {
  renderRuns();
  renderRun();
  renderCompare();
}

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
  $('app').hidden = false;
  $('open').addEventListener('change', (event) => openFiles([...event.target.files]));
  $('tolerance').addEventListener('input', renderCompare);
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
