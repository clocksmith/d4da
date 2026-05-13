import { withChoreography } from "../_shared/choreography.js";
import { createFlagshipLifecycleBundle } from "../_shared/flagship-panel.js";

const bundle = createFlagshipLifecycleBundle({
  family: "briefing",
  title: "Briefing Sources",
  outputKey: "items",
  role: "source.collect",
  emptyText: "No briefing sources collected yet",
  valueLabel: "sources"
});

export default withChoreography(bundle);
