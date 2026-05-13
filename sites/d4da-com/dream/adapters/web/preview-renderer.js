import { sha256HexJSON, sha256HexString } from "../../core/util/hash.js";
import { isObj } from "../../core/util/helpers.js";

// Progressive preview renderer.
//
// Paints revision-scoped F1 (shell) → F2 (structure) → F3 (content) frames
// while typing continues. Preview nodes render with explicit `draft_*`
// affordances and never bind effect handlers; interactive controls stay
// visibly disabled until commit reconciliation replaces the preview tree
// with a committed UIGraph.
//
// Transport-agnostic: the mount adapter is injected so this module can be
// exercised by unit tests without a DOM.

const FRAME_ORDER = Object.freeze(["F1_shell", "F2_structure", "F3_content"]);
const FRAME_INDEX = new Map(FRAME_ORDER.map((f, i) => [f, i]));

const AFFORDANCE_BY_FRAME = Object.freeze({
  F1_shell: "draft_skeleton",
  F2_structure: "draft_skeleton",
  F3_content: "draft_interactive_readonly"
});

// Minimal shell grammar keyed by designIntent.archetype. The grammar intent is
// only to produce a deterministic, accessible F1 layout from typed TaskContract
// fields — there is no model inference on this path.
const ARCHETYPE_SHELLS = Object.freeze({
  planner: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    primarySlot: { primitiveId: "input.button", slot: "primary_action" },
    body: { primitiveId: "layout.stack", slot: "options" }
  },
  feed: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    body: { primitiveId: "layout.scroll", slot: "feed" }
  },
  viewer: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    body: { primitiveId: "layout.stack", slot: "content" }
  },
  editor: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    body: { primitiveId: "layout.row", slot: "editor_preview" },
    primarySlot: { primitiveId: "input.button", slot: "export" }
  },
  transactor: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    body: { primitiveId: "layout.stack", slot: "review" },
    primarySlot: { primitiveId: "input.button", slot: "confirm" }
  },
  decision_board: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    body: { primitiveId: "layout.grid", slot: "options" },
    primarySlot: { primitiveId: "input.button", slot: "share" }
  },
  dashboard: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "goal" },
    body: { primitiveId: "layout.grid", slot: "panels" }
  },
  wizard: {
    primitiveId: "layout.col",
    header: { primitiveId: "text.heading", slot: "step" },
    body: { primitiveId: "layout.stack", slot: "current_step" },
    primarySlot: { primitiveId: "input.button", slot: "next" }
  }
});

function frameRank(frame) {
  if (!FRAME_INDEX.has(frame)) throw new Error(`preview-renderer: unknown frame=${frame}`);
  return FRAME_INDEX.get(frame);
}

function shellFor(archetype) {
  return ARCHETYPE_SHELLS[archetype] || ARCHETYPE_SHELLS.planner;
}

function makeNode({ nodeId, primitiveId, affordance, params, children }) {
  const node = {
    nodeId,
    primitiveId,
    affordance
  };
  if (isObj(params)) node.params = params;
  if (Array.isArray(children) && children.length) node.children = children;
  return node;
}

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

export function buildPreviewUIGraph({ taskContract, frame, nowIso }) {
  if (!isObj(taskContract)) {
    throw new Error("preview-renderer: taskContract required");
  }
  if (!FRAME_INDEX.has(frame)) {
    throw new Error(`preview-renderer: invalid frame=${frame}`);
  }
  const revisionRef = taskContract.revisionRef;
  if (!isObj(revisionRef)) {
    throw new Error("preview-renderer: taskContract.revisionRef required");
  }
  const archetype = taskContract?.designIntent?.archetype || "planner";
  const shell = shellFor(archetype);
  const aff = AFFORDANCE_BY_FRAME[frame];
  const rank = frameRank(frame);

  const children = [];
  if (shell.header) {
    children.push(makeNode({
      nodeId: "preview_header",
      primitiveId: shell.header.primitiveId,
      affordance: aff,
      params: { text: taskContract.goal || "" }
    }));
  }
  if (shell.body) {
    const bodyChildren = [];
    if (rank >= 1) {
      // F2 adds skeleton placeholders.
      bodyChildren.push(makeNode({
        nodeId: "preview_body_skeleton",
        primitiveId: "feedback.spinner",
        affordance: "draft_skeleton"
      }));
    }
    if (rank >= 2 && Array.isArray(taskContract.stateSlots)) {
      // F3 renders state-slot placeholders as read-only rows.
      for (const slot of taskContract.stateSlots.slice(0, 6)) {
        bodyChildren.push(makeNode({
          nodeId: `preview_slot_${slot.slotId}`,
          primitiveId: "text.body",
          affordance: "draft_interactive_readonly",
          params: { text: slot.slotId }
        }));
      }
    }
    children.push(makeNode({
      nodeId: "preview_body",
      primitiveId: shell.body.primitiveId,
      affordance: aff,
      children: bodyChildren
    }));
  }
  if (shell.primarySlot && rank >= 1) {
    children.push(makeNode({
      nodeId: "preview_primary",
      primitiveId: shell.primarySlot.primitiveId,
      affordance: "draft_interactive_readonly",
      params: { label: taskContract?.designIntent?.primaryAction || "Run" }
    }));
  }

  const root = makeNode({
    nodeId: "preview_root",
    primitiveId: shell.primitiveId,
    affordance: aff,
    children
  });

  const provenance = {
    source: "grammar",
    outputHash: toHashObject(sha256HexJSON({ archetype, frame, root })),
    grammarId: "preview-grammar-v0"
  };
  const previewUIGraphId = `pug_${sha256HexString(
    `${revisionRef.sessionId}:${revisionRef.revision}:${frame}:${provenance.outputHash.hex}`
  ).slice(0, 16)}`;

  return Object.freeze({
    previewUIGraphId,
    revisionRef: { sessionId: revisionRef.sessionId, revision: revisionRef.revision },
    draft: true,
    frame,
    archetype,
    root,
    provenance: Object.freeze({
      ...provenance,
      createdAt: typeof nowIso === "function" ? nowIso() : (typeof nowIso === "string" ? nowIso : new Date().toISOString())
    })
  });
}

// Reconcile a PreviewUIGraph into a committed UIGraph after commitCheck has
// produced a CommittedReceipt. The preview supplies nothing authoritative —
// the committed UIGraph is the one whose nodes are allowed to bind effects.
export function reconcileToCommitted({ previewUIGraph, committedUIGraph, commitReceipt }) {
  if (!isObj(previewUIGraph)) {
    throw new Error("preview-renderer: previewUIGraph required for reconcile");
  }
  if (!isObj(committedUIGraph)) {
    throw new Error("preview-renderer: committedUIGraph required for reconcile");
  }
  if (!isObj(commitReceipt) || commitReceipt.scope !== "committed") {
    throw new Error("preview-renderer: committedReceipt with scope=committed required");
  }
  if (!commitReceipt?.inputs?.intentRevisionHash) {
    throw new Error("preview-renderer: committedReceipt missing inputs.intentRevisionHash");
  }
  return Object.freeze({
    committedUIGraph,
    previewUIGraphId: previewUIGraph.previewUIGraphId,
    receiptId: commitReceipt.receiptId,
    reconciledAt: new Date().toISOString()
  });
}

export function createPreviewRenderer({ mountAdapter, nowIso } = {}) {
  if (!isObj(mountAdapter) || typeof mountAdapter.mount !== "function") {
    throw new Error("preview-renderer: mountAdapter.mount required");
  }
  const unmount = typeof mountAdapter.unmount === "function" ? mountAdapter.unmount : null;
  let current = null;

  function paint({ taskContract, frame }) {
    const pug = buildPreviewUIGraph({ taskContract, frame, nowIso });
    const mounted = mountAdapter.mount(pug, {
      replacesPreviewId: current?.previewUIGraphId || null
    });
    current = pug;
    return { previewUIGraph: pug, mounted };
  }

  function reconcile({ committedUIGraph, commitReceipt }) {
    if (!current) return null;
    const reconciled = reconcileToCommitted({
      previewUIGraph: current,
      committedUIGraph,
      commitReceipt
    });
    if (unmount) unmount(current, { reason: "committed" });
    current = null;
    return reconciled;
  }

  function clear({ reason } = {}) {
    if (!current) return;
    if (unmount) unmount(current, { reason: reason || "cleared" });
    current = null;
  }

  return Object.freeze({ paint, reconcile, clear });
}

export { FRAME_ORDER, AFFORDANCE_BY_FRAME, ARCHETYPE_SHELLS };
