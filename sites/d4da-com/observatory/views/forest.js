// Continuation Forest: where the answer could have gone. At the selected token
// it shows the listed alternatives as a probability ribbon, with the unlisted
// probability as its own band, and below it the tree of branches that were
// actually run. An alternative that was not run stays "not run" until it is.

import { alternatives, answerIndex, forest } from '../shared-run.js';
import { $, h, percent, visible } from '../viz/dom.js';
import { provenanceMark } from '../viz/provenance.js';
import { ribbon } from '../viz/ribbon.js';

export function renderForest({ run, runs, selection, why, canRun, actions }) {
  const index = answerIndex(run, selection.get().position);
  const view = index === null ? null : alternatives(run, index, runs);
  $('token-panel').hidden = index === null;
  if (index !== null) {
    const token = run.tokens[index];
    $('token-title').replaceChildren(`At answer token ${index + 1}: "${visible(token.text)}" `, view ? provenanceMark('measured', 'Next-token probabilities the model gave at this point.') : provenanceMark('missing'));
    const body = $('candidates').tBodies[0];
    if (!view) {
      body.replaceChildren();
      $('fork-ribbon').replaceChildren();
      $('token-note').textContent = 'This run did not record alternatives for its tokens.';
    } else {
      const pick = (candidate) => {
        if (candidate.state === 'run') actions.showRun(candidate.branchRunId);
        else if (candidate.state === 'not-run') actions.branch(run, index, candidate.tokenId);
      };
      $('fork-ribbon').replaceChildren(ribbon(view.candidates.map((candidate) => ({ ...candidate, key: candidate.tokenId, text: visible(candidate.text) })),
        { label: `What the model could have said at answer token ${index + 1}`, onPick: pick, unavailable: canRun ? '' : (why || 'A run is in progress.') }));
      body.replaceChildren(...view.candidates.map((candidate) => h('tr', {},
        h('td', {}, h('code', {}, visible(candidate.text))),
        h('td', { className: 'site-num' }, percent(candidate.probability)),
        h('td', {}, candidate.state === 'taken' ? 'taken by this run'
          : candidate.state === 'run' ? h('button', { className: 'btn btn-small', type: 'button', on: { click: () => pick(candidate) } }, 'Show this branch')
            : [provenanceMark('unrun'), ' ', h('button', { className: 'btn btn-small', type: 'button', disabled: !canRun, title: why, on: { click: () => pick(candidate) } }, 'Continue from here')]),
      )), h('tr', {},
        h('td', { className: 'demo-note' }, `every other token (${view.candidates.length} are listed)`),
        h('td', { className: 'site-num demo-note' }, percent(view.unlistedProbability)),
        h('td', { className: 'demo-note' }, 'not listed, so not available to continue from'),
      ));
      const notRun = view.candidates.filter((candidate) => candidate.state === 'not-run').length;
      $('token-note').textContent = [notRun ? `${notRun} listed alternative${notRun === 1 ? ' has' : 's have'} not been run: what would follow is unknown until it is.` : '', why].filter(Boolean).join(' ');
    }
  }

  // The whole tree this run belongs to, from its root.
  let root = run;
  for (let parent; root.parent && (parent = runs.find((candidate) => candidate.id === root.parent.runId)); root = parent);
  const draw = (node) => h('li', {},
    node.run.parent ? h('span', { className: 'demo-note' }, `at token ${node.run.parent.index + 1}, "${visible(node.run.parent.tokenText)}"${Number.isFinite(node.run.parent.probability) ? ` (${percent(node.run.parent.probability)})` : ''} instead: `) : null,
    node.run.id === run.id ? h('strong', {}, node.run.outputText || '(no text)') : h('a', { href: '#', on: { click: (event) => { event.preventDefault(); actions.showRun(node.run.id); } } }, node.run.outputText || '(no text)'),
    node.branches.length ? h('ul', { className: 'site-forest' }, ...node.branches.map(draw)) : null,
  );
  const tree = forest(root, runs);
  $('forest').replaceChildren(draw(tree));
  $('forest-note').textContent = root.parent
    ? 'This run continues a run that is not open here, so the tree starts at this branch.'
    : tree.branches.length ? 'Each branch replays the exact tokens before its fork, puts a different token there, and lets the model continue.'
      : 'No branches yet. Select a token in the answer and continue from one of its alternatives.';
}
