import { withChoreography } from "../_shared/choreography.js";
import { createFlagshipLifecycleBundle } from "../_shared/flagship-panel.js";

const bundle = createFlagshipLifecycleBundle({
  family: "briefing",
  title: "Briefing State",
  outputKey: "state",
  role: "state.track",
  emptyText: "No briefing state persisted yet",
  valueLabel: "state"
});

export default withChoreography(bundle);
