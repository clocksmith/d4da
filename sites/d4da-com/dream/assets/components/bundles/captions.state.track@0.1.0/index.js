import { withChoreography } from "../_shared/choreography.js";
import { createFlagshipLifecycleBundle } from "../_shared/flagship-panel.js";

const bundle = createFlagshipLifecycleBundle({
  family: "captions",
  title: "Caption State",
  outputKey: "state",
  role: "state.track",
  emptyText: "No caption state persisted yet",
  valueLabel: "state"
});

export default withChoreography(bundle);
