// Test my device: designed states only. Nothing downloads, nothing executes, no result
// is fabricated. The state switcher shows what the surface must say in each state.
import { h, clear, mount } from '../dom.js';
import { text } from '../format.js';

const STATES = ['idle', 'consent', 'downloading', 'running', 'cancelled', 'unsupported', 'failed', 'results'];

export function renderDevice(container, index) {
  const pinned = index.rows.find(r => r.subject.model === 'gemma-3-270m-it-q4k-ehf16-af32' && r.ledger === 'doppler-scoreboard') ?? index.rows.find(r => r.ledger === 'doppler-scoreboard' && r.artifact?.sizeLabel);
  let current = 'idle';
  const panel = h('div', { class: 'bx-state-panel card', 'aria-live': 'polite' });
  const switcher = h('fieldset', { class: 'bx-state-switcher' }, h('legend', null, 'Designed state'), STATES.map(s => h('label', { class: 'bx-radio' }, h('input', { type: 'radio', name: 'device-state', value: s, checked: s === current, onchange: () => { current = s; render(); } }), s)));
  mount(container, 
    h('h1', { class: 'bx-h1', id: 'view-title' }, 'Test my device'),
    h('p', { class: 'bx-designed', role: 'note' }, 'Designed state. This surface does not exist yet: no model downloads, nothing runs, and no result below is real. The ledger rows referenced are real.'),
    h('p', { class: 'bx-lede' }, 'The proposal: one pinned model and one task suite, the download size and cache state before consent, an immediate cancel, unknown hardware shown as unknown, local results first beside matched reference rows, and contribution strictly opt-in. All animation and non-essential repaints freeze while a run executes, and the acceptance gate measures whether the page still shifts results instead of assuming it does not.'),
    switcher, panel);

  function pinnedBlock() {
    if (!pinned) return h('p', { class: 'bx-muted' }, 'No pinned candidate is in the dataset.');
    return h('dl', { class: 'bx-dl' },
      h('dt', null, 'Proposed pinned model'), h('dd', null, `${pinned.subject.modelLabel} (${text(pinned.subject.quantization)})`),
      h('dt', null, 'Download size (from the ledger)'), h('dd', null, text(pinned.artifact?.sizeLabel)),
      h('dt', null, 'Task suite'), h('dd', null, `${text(pinned.workload.id)} on ${text(pinned.subject.surface)} (the same workload the scoreboard compares)`),
      h('dt', null, 'Reference rows'), h('dd', null, h('a', { href: `#/row/${encodeURIComponent(pinned.id)}` }, 'open the matched reference row')));
  }

  function render() {
    const body = {
      idle: () => [h('h2', { class: 'bx-h3' }, 'Before anything happens'), pinnedBlock(), h('p', null, 'Nothing is downloaded until you confirm. Your hardware is read only after consent, and any field the browser does not expose is shown as unknown, never guessed.'), h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, 'Continue (disabled in the design)')],
      consent: () => [h('h2', { class: 'bx-h3' }, 'Consent'), h('ul', null, h('li', null, `Download ${text(pinned?.artifact?.sizeLabel)} of model weights to this browser's storage.`), h('li', null, 'Run the task suite on your GPU through WebGPU. Expected duration is unknown until a first run completes on hardware like yours.'), h('li', null, 'Keep results on this device. Contribution is a separate, later choice.')), h('label', { class: 'checkbox-label' }, h('input', { type: 'checkbox', disabled: true }), ' I understand what will be downloaded and run'), h('div', null, h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, 'Download and run'), ' ', h('button', { type: 'button', class: 'btn', disabled: true }, 'Cancel'))],
      downloading: () => [h('h2', { class: 'bx-h3' }, 'Downloading'), h('p', null, 'Progress: unknown of ', text(pinned?.artifact?.sizeLabel), '. Cache state: unknown.'), h('p', null, 'Cancel stays available throughout and leaves nothing running.'), h('button', { type: 'button', class: 'btn', disabled: true }, 'Cancel')],
      running: () => [h('h2', { class: 'bx-h3' }, 'Running'), h('p', { class: 'bx-motion-freeze' }, 'Motion frozen. Charts, transitions and the WebGL2 layer are suspended so the page does not compete with the measurement.'), h('p', null, 'Workload: ', text(pinned?.workload.id), '. Runs completed: unknown. Elapsed: shown from the runner clock only once it reports.'), h('button', { type: 'button', class: 'btn', disabled: true }, 'Cancel run')],
      cancelled: () => [h('h2', { class: 'bx-h3' }, 'Cancelled'), h('p', null, 'The run stopped at your request. Partial results are not shown as results. Downloaded weights stay cached unless you clear them.'), h('button', { type: 'button', class: 'btn', disabled: true }, 'Clear downloaded weights')],
      unsupported: () => [h('h2', { class: 'bx-h3' }, 'Unsupported here'), h('p', null, 'This browser does not expose WebGPU, so the suite cannot run. That is a fact about the browser, not a benchmark result, and it is never recorded as a failure.'), h('p', null, 'You can still read every result and receipt in Explore.')],
      failed: () => [h('h2', { class: 'bx-h3' }, 'Run failed'), h('p', null, 'The runner reported an error. The error text and the configuration are shown verbatim and can be copied; nothing is submitted.'), h('pre', { class: 'bx-pre' }, '[runner error text appears here verbatim]')],
      results: () => [h('h2', { class: 'bx-h3' }, 'Your results (local only)'), h('p', { class: 'bx-muted' }, 'In the design, your measured values appear in the left column once a run has completed. No value is shown here because none exists.'), h('table', { class: 'bx-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Metric'), h('th', { scope: 'col' }, 'Your device'), h('th', { scope: 'col' }, 'Matched reference row'))), h('tbody', null, (pinned?.metrics ?? []).map(m => h('tr', null, h('th', { scope: 'row' }, m.label), h('td', null, 'not run'), h('td', { class: 'bx-num' }, m.value === null ? 'unknown' : `${m.value} ${text(m.unit)}`))))), h('dl', { class: 'bx-dl' }, h('dt', null, 'GPU'), h('dd', null, 'unknown until the browser reports it'), h('dt', null, 'Memory'), h('dd', null, 'unknown; browsers rarely expose it and it is never estimated')), h('label', { class: 'checkbox-label' }, h('input', { type: 'checkbox', disabled: true }), ' Contribute this receipt publicly (off by default)')],
    }[current]();
    mount(panel, h('div', { class: 'card-body' }, body));
  }
  render();
}
