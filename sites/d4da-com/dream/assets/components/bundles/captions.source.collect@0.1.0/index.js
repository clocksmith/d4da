import { withChoreography } from "../_shared/choreography.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";
import {
  anyEffectFailed,
  countResolvedEffects,
  mountFlagshipPanel,
  rowsFromValue,
  summarizeEffectTypes,
  summarizeValue
} from "../_shared/flagship-panel.js";

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      items: node?.params?.items ?? inputs?.items ?? null
    };
  },

  async mount({ root }) {
    const panel = mountFlagshipPanel(root, {
      family: "captions",
      role: "source.collect",
      title: "Caption Source",
      emptyText: "No audio source captured yet"
    });
    const sensorPanel = attachSensorPanel(root.ownerDocument, root);

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const items = outputs?.items ?? null;
        const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
        const failed = anyEffectFailed(reqs, ctx?.outcomesByEffectId);
        const status = failed ? "error" : (items ? "success" : (reqs.length > 0 && resolved < reqs.length ? "loading" : "empty"));
        panel.update({
          title: items ? "Caption source ready" : "Caption Source",
          subtitle: reqs.length ? `effects ${resolved}/${reqs.length}` : "microphone, file, or stream input",
          status,
          metrics: [
            { label: "items", value: summarizeValue(items) },
            { label: "effects", value: summarizeEffectTypes(reqs) },
            { label: "resolved", value: `${resolved}/${reqs.length}` }
          ],
          items: rowsFromValue(items),
          emptyMessage: status === "loading" ? "Caption source is waiting on audio capture." : "No source items yet.",
          debug: { inputs, outputs, effectRequests: reqs }
        });
        sensorPanel.update(node, ctx);
      }
    };
  }
};

export default withChoreography(bundle);
