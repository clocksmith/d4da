import { withChoreography } from "../_shared/choreography.js";
import { createFlagshipLifecycleBundle } from "../_shared/flagship-panel.js";

const bundle = createFlagshipLifecycleBundle({
  family: "captions",
  title: "Caption Extract",
  outputKey: "signals",
  role: "xform.extract",
  emptyText: "No caption signals yet",
  valueLabel: "signals"
});

export default withChoreography(bundle);
