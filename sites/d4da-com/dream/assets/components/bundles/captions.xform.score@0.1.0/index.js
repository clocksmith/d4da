import { withChoreography } from "../_shared/choreography.js";
import { createFlagshipLifecycleBundle } from "../_shared/flagship-panel.js";

const bundle = createFlagshipLifecycleBundle({
  family: "captions",
  title: "Caption Ranking",
  outputKey: "ranked",
  role: "xform.score",
  emptyText: "No caption candidates ranked yet",
  valueLabel: "ranked"
});

export default withChoreography(bundle);
