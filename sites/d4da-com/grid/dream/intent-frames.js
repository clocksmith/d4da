export const INTENT_FRAME_VERSION = 'grid.intent-composition-frames.v1';

const FRAME_RULES = [
  {
    id: 'defended_landmark',
    label: 'defended landmark',
    test: ({ lower, hasObject, hasReduction }) => hasObject('castle') || hasReduction('defended_keep') || /\b(castle|fortress|citadel|keep|defend|defensive)\b/.test(lower),
    confidence: 0.92,
    slots: [
      slot('castle', 'fortified', 'landmark', { required: true }),
      slot('wall', 'wall', 'structure', { requiredWhen: /\b(defend|defensive|wall|walls|rampart|ramparts|battlement|battlements|keep|fortress|citadel|moat|drawbridge)\b/ }),
      slot('moat', 'water_ring', 'structure', { requiredWhen: /\b(moat|drawbridge|defend|defensive)\b/ }),
      slot('drawbridge', 'bridge', 'structure', { requiredWhen: /\b(drawbridge|moat|defend|defensive)\b/ }),
    ],
    edges: [
      edge('wall', 'around', 'castle'),
      edge('moat', 'around', 'castle'),
      edge('drawbridge', 'in_front_of', 'castle'),
    ],
  },
  {
    id: 'market_plaza',
    label: 'market plaza',
    test: ({ lower, hasObject }) => hasObject('market') && (hasObject('fountain') || /\b(around|plaza|square|courtyard|fountain)\b/.test(lower)),
    confidence: 0.88,
    slots: [
      slot('market', 'market', 'structure', { required: true, count: 4 }),
      slot('fountain', 'fountain', 'landmark', { requiredWhen: /\bfountain|well|cistern\b/ }),
    ],
    edges: [
      edge('market', 'around', 'fountain'),
    ],
    features: ['hasFountain', 'hasLanterns'],
  },
  {
    id: 'lived_in_bedroom',
    label: 'lived-in bedroom',
    test: ({ lower, hasObject, hasFeature }) => hasFeature('hasBedroom') || hasObject('bed') || /\b(bedroom|nursery|playroom|kids room|child.?s bedroom|toy room)\b/.test(lower),
    confidence: 0.86,
    slots: [
      slot('bed', 'furniture', 'room-prop', { requiredWhen: /\bbed|bedroom|nursery|crib\b/ }),
      slot('window', 'wall_feature', 'room-prop', { requiredWhen: /\bwindow|moonlight|moonlit\b/ }),
      slot('toy', 'toy', 'room-prop', { requiredWhen: /\btoy|toys|blocks|playroom|child.?s bedroom|kids room\b/, count: 4 }),
    ],
    edges: [
      edge('bed', 'beside', 'window', { requiredWhen: /\bbed\b.*\b(by|near|beside|under)\b.*\bwindow\b/ }),
      edge('toy', 'near', 'bed'),
    ],
    components: ['scene/bedroom'],
  },
  {
    id: 'learning_rows',
    label: 'learning room rows',
    test: ({ hasObject, hasDesire }) => hasObject('classroom') || hasDesire('learning'),
    confidence: 0.84,
    slots: [
      slot('classroom', 'room_set', 'room-shell', { required: true }),
      slot('table', 'furniture', 'room-prop', { required: true, count: 4 }),
      slot('chair', 'furniture', 'room-prop', { required: true, count: 6 }),
    ],
    edges: [
      edge('table', 'in_front_of', 'classroom'),
      edge('chair', 'near', 'table'),
    ],
  },
  {
    id: 'performance_hall',
    label: 'performance hall',
    test: ({ hasObject, hasDesire }) => hasObject('theater') || hasDesire('performance'),
    confidence: 0.86,
    slots: [
      slot('theater', 'room_set', 'room-shell', { required: true }),
      slot('chair', 'furniture', 'room-prop', { required: true, count: 8 }),
    ],
    edges: [
      edge('chair', 'in_front_of', 'theater'),
    ],
  },
];

export function buildCompositionFrames({
  intentText = '',
  intentState = null,
  objects = [],
  features = {},
  graphReduction = null,
} = {}) {
  const lower = String(intentText || '').toLowerCase();
  const objectKinds = new Set((objects || []).map((o) => o.kind).filter(Boolean));
  const reductionIds = new Set((graphReduction?.reductions || []).map((r) => r.id));
  const desire = intentState?.sceneFunction?.id || intentState?.desire?.id || null;
  const ctx = {
    lower,
    hasObject: (kind) => objectKinds.has(kind),
    hasReduction: (id) => reductionIds.has(id),
    hasFeature: (feature) => !!features?.[feature],
    hasDesire: (id) => desire === id,
  };

  const frames = [];
  const synthesizedObjects = [];
  const synthesizedRelations = [];
  const componentBoosts = new Set();
  const featureBoosts = new Set();

  for (const rule of FRAME_RULES) {
    if (!rule.test(ctx)) continue;
    const frame = {
      id: rule.id,
      label: rule.label,
      confidence: rule.confidence,
      slots: [],
      edges: [],
      source: 'composition_frame',
    };
    for (const feature of rule.features || []) featureBoosts.add(feature);
    for (const componentId of rule.components || []) componentBoosts.add(componentId);

    for (const slotDef of rule.slots || []) {
      const required = slotRequired(slotDef, lower);
      const exists = objectKinds.has(slotDef.kind);
      if (!required && !exists) continue;
      const frameSlot = {
        kind: slotDef.kind,
        assembly: slotDef.assembly || null,
        role: slotDef.role || 'prop',
        count: slotDef.count || 1,
        required,
        materialized: exists || required,
        sourceFrame: rule.id,
      };
      frame.slots.push(frameSlot);
      if (!exists && required) {
        synthesizedObjects.push(objectFromSlot(rule, frameSlot, lower));
        objectKinds.add(slotDef.kind);
      }
      if (slotDef.kind === 'drawbridge' && (exists || required)) featureBoosts.add('hasBridge');
      if (slotDef.kind === 'fountain' && (exists || required)) featureBoosts.add('hasFountain');
    }

    for (const edgeDef of rule.edges || []) {
      if (!slotRequired(edgeDef, lower) && !(objectKinds.has(edgeDef.from) && objectKinds.has(edgeDef.to))) continue;
      if (!objectKinds.has(edgeDef.from) || !objectKinds.has(edgeDef.to)) continue;
      const frameEdge = {
        kind: edgeDef.kind,
        from: edgeDef.from,
        to: edgeDef.to,
        sourceFrame: rule.id,
        required: slotRequired(edgeDef, lower),
      };
      frame.edges.push(frameEdge);
      synthesizedRelations.push({
        kind: edgeDef.kind,
        from: edgeDef.from,
        to: edgeDef.to,
        inferred: true,
        sourceFrame: rule.id,
      });
    }

    if (frame.slots.length || frame.edges.length) frames.push(frame);
  }

  return {
    version: 1,
    frameVersion: INTENT_FRAME_VERSION,
    frames,
    objects: synthesizedObjects,
    relations: synthesizedRelations,
    components: [...componentBoosts].map((componentId) => ({ componentId, reason: 'composition_frame', weight: 2.4 })),
    features: Object.fromEntries([...featureBoosts].map((feature) => [feature, true])),
  };
}

function slot(kind, assembly, role, opts = {}) {
  return { kind, assembly, role, count: opts.count || 1, required: !!opts.required, requiredWhen: opts.requiredWhen || null };
}

function edge(from, kind, to, opts = {}) {
  return { from, kind, to, required: !!opts.required, requiredWhen: opts.requiredWhen || null };
}

function slotRequired(def, lower) {
  if (def.required) return true;
  if (def.requiredWhen instanceof RegExp) return def.requiredWhen.test(lower);
  return false;
}

function objectFromSlot(rule, slotDef, lower) {
  return {
    id: `composition_frame:${rule.id}:${slotDef.kind}`,
    label: labelForKind(slotDef.kind),
    kind: slotDef.kind,
    assembly: slotDef.assembly || null,
    conceptPath: ['composition_frame', rule.id],
    sourceConcept: `composition_frame:${rule.id}`,
    phrase: framePhrase(rule, slotDef, lower),
    count: slotDef.count || 1,
    color: null,
    modifiers: modifiersForFrame(rule.id, lower),
    tags: tagsForRole(slotDef.role),
    confidence: rule.confidence,
  };
}

function framePhrase(rule, slotDef, lower) {
  const terms = [slotDef.kind.replace(/_/g, ' '), rule.label].filter(Boolean);
  return terms.find((term) => lower.includes(term)) || rule.label;
}

function labelForKind(kind) {
  return String(kind || 'object').replace(/_/g, ' ');
}

function tagsForRole(role) {
  if (role === 'landmark') return ['landmark', 'structure'];
  if (role === 'structure') return ['structure'];
  if (role === 'room-shell' || role === 'room-prop') return ['interior'];
  if (role === 'vehicle') return ['vehicle'];
  return [];
}

function modifiersForFrame(frameId, lower) {
  const out = [];
  if (frameId === 'defended_landmark') out.push('stone');
  if (/\bruined|crumbling|broken|abandoned\b/.test(lower)) out.push('ruined');
  if (/\bwooden|wood\b/.test(lower)) out.push('wooden');
  return out;
}
