// Layer Journey: how the selected token's representation moved through the
// layers. What is drawn is measured activity: how far each layer's output is
// from the one before. It is not a cause, and it is not what the model "would
// have said" at that layer. That second question needs each layer's output
// projected onto the vocabulary, which no Doppler runtime offers yet, so it is
// shown as a gap and not guessed.

import { answerIndex, layerChanges } from '../shared-run.js';
import { $, h, visible, where } from '../viz/dom.js';
import { gap } from '../viz/gap.js';
import { openInspector } from '../viz/inspect.js';
import { provenanceMark } from '../viz/provenance.js';
import { magnitudeShare } from '../viz/scale.js';
import { track } from '../viz/track.js';

export function renderJourney({ run, selection }) {
  const { position, layer: chosen } = selection.get();
  const root = $('journey');
  if (position === null) { root.replaceChildren(h('p', { className: 'demo-note' }, 'Select a token in the answer to follow it through the layers.')); return; }
  const index = answerIndex(run, position);
  const name = index === null ? `input token ${position + 1}` : `answer token ${index + 1}, "${visible(run.tokens[index].text)}"`;
  const changes = layerChanges(run, position);
  if (!changes) {
    root.replaceChildren(gap({ what: run.layerOutputs ? `This run did not record layer outputs at ${name}.` : 'This run was recorded without layer outputs.' }));
    return;
  }
  const largest = Math.max(0, ...changes.map((row) => row.change ?? 0));
  const inspect = (layer) => {
    selection.select({ layer });
    if (layer === null) return;
    const row = changes[layer];
    openInspector({
      title: `Layer ${layer + 1} at ${name}`,
      value: row.change === null ? null : `${row.change.toExponential(3)} relative change from layer ${layer}`,
      provenance: row.change === null ? 'missing' : 'derived',
      rows: [['Size of this layer\'s output', row.size === null ? null : row.size.toPrecision(5)], ['Rule', 'distance from the previous layer\'s output, divided by this output\'s size']],
      source: `layer outputs recorded by ${run.observation.policyId ?? 'an unrecorded tier'}`,
      precision: run.environment.activationDtype,
      device: where(run),
    });
  };
  root.replaceChildren(
    h('p', {}, provenanceMark('derived', 'Computed from the layer outputs this run recorded.'), ` How far each layer moved the representation at ${name}. Darker is a larger change. This is activity, not cause.`),
    track({
      count: changes.length,
      selected: chosen,
      label: `Change per layer at ${name}`,
      strength: (layer) => (changes[layer].change === null ? null : magnitudeShare(changes[layer].change, largest)),
      title: (layer) => `Layer ${layer + 1}: ${changes[layer].change === null ? (layer === 0 ? 'no earlier layer to measure from' : 'not recorded') : `${changes[layer].change.toExponential(1)} relative change`}`,
      onSelect: inspect,
    }),
    h('p', { className: 'demo-note' }, 'Layer 1 is hatched: there is no recorded layer before it to measure from.'),
    gap({ what: 'Which words each layer leaned toward is not shown. That needs every layer\'s output projected through the model\'s final normalization and output weights; no Doppler runtime does that yet, and this page does not estimate it.' }),
  );
}
