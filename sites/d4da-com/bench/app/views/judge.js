// Judge: designed states only. No prompt-response pairs exist on disk, so the pair
// state shows placeholders and says so. Preference is never merged with correctness.
import { h, clear, mount } from '../dom.js';

const STATES = ['intro', 'empty', 'pair', 'results'];

export function renderJudge(container) {
  let current = 'intro';
  const panel = h('div', { class: 'bx-state-panel card', 'aria-live': 'polite' });
  const switcher = h('fieldset', { class: 'bx-state-switcher' }, h('legend', null, 'Designed state'), STATES.map(s => h('label', { class: 'bx-radio' }, h('input', { type: 'radio', name: 'judge-state', value: s, checked: s === current, onchange: () => { current = s; render(); } }), s)));
  mount(container, 
    h('h1', { class: 'bx-h1', id: 'view-title' }, 'Judge'),
    h('p', { class: 'bx-designed', role: 'note' }, 'Designed state. No votes exist, no responses are shown, and nothing is recorded. The only paired outputs on disk today are same-model Doppler configuration runs that retained readiness receipts rather than responses, so a v0 Judge would be a same-model path comparison and must say so.'),
    h('p', { class: 'bx-lede' }, 'Blind A/B on shared prompts with five choices: A, B, tie, both bad, unable to judge. Human preference is reported with vote counts and uncertainty, apart from measured correctness and speed. Retention of a judgment and its use for training are two separate consents.'),
    switcher, panel);

  function render() {
    const body = {
      intro: () => [h('h2', { class: 'bx-h3' }, 'How judging would work'), h('ol', null, h('li', null, 'You see one prompt and two responses labeled A and B. Which model produced which is hidden until you vote.'), h('li', null, 'You choose A, B, tie, both bad, or unable to judge.'), h('li', null, 'After voting, the identities are revealed with the measured correctness and speed rows for both, kept in a separate panel from the vote.')), h('fieldset', { class: 'bx-consent' }, h('legend', null, 'Consents (separate)'), h('label', { class: 'checkbox-label' }, h('input', { type: 'checkbox', disabled: true }), ' Keep my judgment in the public tally'), h('label', { class: 'checkbox-label' }, h('input', { type: 'checkbox', disabled: true }), ' Allow my judgment to be used for model training'))],
      empty: () => [h('h2', { class: 'bx-h3' }, 'No pairs available'), h('p', null, 'There are no prerecorded prompt-response pairs in the workspace receipts. This state is what a visitor sees today. It is not an error, and it does not imply any model is better.')],
      pair: () => [h('h2', { class: 'bx-h3' }, 'A pair (placeholder)'), h('p', { class: 'bx-muted' }, 'Prompt: [shared prompt text]'), h('div', { class: 'bx-pair' }, h('section', { class: 'card', 'aria-label': 'Response A' }, h('div', { class: 'card-header' }, 'A'), h('div', { class: 'card-body bx-muted' }, '[response A — none recorded]')), h('section', { class: 'card', 'aria-label': 'Response B' }, h('div', { class: 'card-header' }, 'B'), h('div', { class: 'card-body bx-muted' }, '[response B — none recorded]'))), h('div', { class: 'bx-vote', role: 'group', 'aria-label': 'Your judgment' }, ['A is better', 'B is better', 'Tie', 'Both bad', 'Unable to judge'].map(l => h('button', { type: 'button', class: 'btn', disabled: true }, l))), h('p', { class: 'bx-small bx-muted' }, 'If the pair came from the same model on two execution paths, the page says "same-model path comparison" above the responses.')],
      results: () => [h('h2', { class: 'bx-h3' }, 'How results would be shown'), h('p', null, 'Vote counts per choice with an uncertainty interval, next to, never merged with, the correctness and speed rows from Explore.'), h('table', { class: 'bx-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Choice'), h('th', { scope: 'col' }, 'Votes'), h('th', { scope: 'col' }, 'Share (95% interval)'))), h('tbody', null, ['A', 'B', 'Tie', 'Both bad', 'Unable to judge'].map(c => h('tr', null, h('th', { scope: 'row' }, c), h('td', null, 'none'), h('td', null, 'unknown'))))), h('p', { class: 'bx-small bx-muted' }, 'No votes exist. The table shows the shape of the result, not a result.')],
    }[current]();
    mount(panel, h('div', { class: 'card-body' }, body));
  }
  render();
}
