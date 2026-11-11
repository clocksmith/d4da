// The Compare page: benchmark results from several devices beside each other.

import { loadFlags } from './flags.js';
import { validateProtocol } from './protocol.js';
import { compareResults, readResult } from './results.js';
import { give, take } from './handoff.js';
import { mountNav, pageHref } from './site.js';

const $ = (id) => document.getElementById(id);
const state = { protocol: null, flags: null, results: [] };

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'on') for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
    else if (key === 'data') Object.assign(node.dataset, value);
    else if (value !== null && value !== undefined && value !== false) node[key] = value;
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const rate = (value) => (Number.isFinite(value) ? `${value.toFixed(1)} tokens/s` : 'not measured');
const seconds = (value) => (Number.isFinite(value) ? `${(value / 1000).toFixed(2)} s` : 'not measured');
const millis = (value) => (Number.isFinite(value) ? `${value.toFixed(0)} ms` : 'not measured');
const VERDICTS = { passed: 'Passed', 'not-eligible': 'Not comparable', failed: 'Did not complete', 'other-protocol': 'Other protocol version' };

function add(value) {
  const result = readResult(value);
  // The same result opened twice is one result.
  const key = `${result.startedAt}|${result.run?.id ?? ''}`;
  if (!state.results.some((existing) => `${existing.startedAt}|${existing.run?.id ?? ''}` === key)) state.results.push(result);
}

async function openFiles(files) {
  const problems = [];
  let opened = 0;
  for (const file of files) {
    try { add(JSON.parse(await file.text())); opened++; }
    catch (error) { problems.push(`${file.name}: ${error instanceof SyntaxError ? 'This file is not JSON.' : error.message}`); }
  }
  $('open-status').textContent = [opened ? `Opened ${opened} file${opened === 1 ? '' : 's'}.` : '', ...problems].filter(Boolean).join(' ');
  $('open').value = '';
  render();
}

function render() {
  const view = compareResults(state.protocol, state.results);
  const any = view.rows.length > 0;
  $('empty').hidden = any;
  $('results').hidden = !any;
  $('clear').hidden = !any;
  $('summary').textContent = any ? `${view.rows.length} result${view.rows.length === 1 ? '' : 's'} opened, ${view.eligible} passing ${state.protocol.id} ${state.protocol.version}.` : '';
  const longest = Math.max(1, ...view.rows.map((row) => row.relativeDecodeRate ?? 0));
  $('results').tBodies[0].replaceChildren(...view.rows.map((row, index) => {
    const s = row.summary;
    const relative = row.relativeDecodeRate;
    return h('tr', { data: { comparable: String(row.comparable), state: row.state } },
      h('td', { className: 'wrap', title: row.userAgent ?? '' }, h('strong', {}, row.adapter), h('br'), row.browser, h('br'), h('span', { className: 'muted' }, `${row.startedAt.replace('T', ' ').slice(0, 16)} UTC${row.runId ? ` · run ${row.runId.slice(4, 10)}` : ''}`)),
      h('td', {}, row.runtime, row.previewRuntime ? [' ', h('span', { className: 'tag', title: 'An unqualified preview build' }, 'preview')] : null, h('br'), h('span', { className: 'muted' }, row.protocol)),
      h('td', {}, h('span', { className: 'verdict', data: { state: row.state }, style: 'font-size: 1rem' }, VERDICTS[row.state])),
      h('td', { className: 'num' }, s ? rate(s.warmDecodeTokensPerSecond) : ''),
      h('td', { className: 'num' }, relative === null ? '' : [index === view.basisIndex ? 'the basis ' : `${relative.toFixed(2)}× `, h('span', { className: 'bar', style: `width: ${Math.max(2, Math.round(relative / longest * 90))}px` })]),
      h('td', { className: 'num' }, s ? millis(s.warmTimeToFirstTokenMs) : ''),
      h('td', { className: 'num' }, s ? seconds(s.warmWallMs) : ''),
      h('td', { className: 'num' }, s ? seconds(s.coldWallMs) : ''),
      h('td', { className: 'num' }, Number.isFinite(row.loadMs) ? `${seconds(row.loadMs)}${row.modelWasSaved === false ? ' with download' : ''}` : ''),
      h('td', {}, state.results[index].run ? h('button', { className: 'secondary small', on: { click: () => { give('run', state.results[index].run); location.href = pageHref('explore', state.flags); } } }, 'Explore') : null),
    );
  }));
  const excluded = view.rows.filter((row) => !row.comparable);
  $('reasons-section').hidden = excluded.length === 0;
  $('reasons').replaceChildren(...excluded.map((row) => h('li', {}, h('strong', {}, `${row.adapter}, ${row.browser}: `), row.reasons.join(' '))));
  // Say plainly how little a comparison rests on.
  $('thin').textContent = !any ? ''
    : view.eligible < 2 ? 'Fewer than two passing results are open, so there is nothing to compare yet.'
      : `The comparison covers ${view.devices} device and browser combination${view.devices === 1 ? '' : 's'} and ${view.runtimes} runtime build${view.runtimes === 1 ? '' : 's'}. `
        + `${view.devices === 1 ? 'Results from one device show how repeatable it is, not how devices differ. ' : ''}`
        + `${view.previews ? `${view.previews} of the passing results ${view.previews === 1 ? 'was' : 'were'} made on a preview runtime that is not qualified. ` : ''}`
        + 'Decoding speed is the median of the repeat runs. Timings are reported by each device; nothing here checks them independently.';
}

async function boot() {
  try {
    state.flags = await loadFlags();
    const response = await fetch(new URL('./config/protocols/device-benchmark.json', import.meta.url), { cache: 'no-store' });
    if (!response.ok) throw new Error(`Protocol file unavailable (HTTP ${response.status}).`);
    state.protocol = validateProtocol(await response.json());
  } catch (error) {
    $('open-status').textContent = `This page could not start: ${error.message}`;
    return;
  }
  mountNav('compare', state.flags);
  $('open').addEventListener('change', (event) => openFiles([...event.target.files]));
  $('clear').addEventListener('click', () => { state.results = []; $('open-status').textContent = ''; render(); });
  const handed = take('result');
  if (handed) { try { add(handed); $('open-status').textContent = 'Opened the result from this device\'s benchmark.'; } catch (error) { $('open-status').textContent = error.message; } }
  globalThis.__DOPPLER_COMPARE__ = state;
  render();
}

boot();
