import { withChoreography } from "../_shared/choreography.js";
import { createFlagshipLifecycleBundle } from "../_shared/flagship-panel.js";

const bundle = createFlagshipLifecycleBundle({
  family: "briefing",
  title: "Briefing Ranking",
  outputKey: "ranked",
  role: "xform.score",
  emptyText: "No briefing candidates ranked yet",
  valueLabel: "ranked"
});

export default withChoreography(bundle);
