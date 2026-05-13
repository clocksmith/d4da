export const SPATIAL_CONSTRAINT_SOLVER_VERSION = 'grid.spatial-constraints.v1';

const RELATION_OFFSETS = {
  near: [-2.8, 0, 1.0],
  beside: [-3.2, 0, 0],
  in_front_of: [0, 0, 3.8],
  behind: [0, 0, -3.8],
  inside: [0, 0, 1.2],
  on: [0, 0.35, -0.35],
  above: [0, 3.2, 0],
  over: [0, 3.0, 0],
  below: [0, -0.1, 2.2],
  under: [0, -0.1, 2.2],
};

export function solveSpatialConstraints(objects = [], relations = [], ctx = {}) {
  const out = objects.map((obj) => ({
    ...obj,
    layout: {
      ...(obj.layout || {}),
      position: [...(obj.layout?.position || [0, 0, 0])],
      reasons: [...(obj.layout?.reasons || [])],
    },
    modifiers: [...(obj.modifiers || [])],
    tags: [...(obj.tags || [])],
  }));
  const solved = [];
  for (const rel of relations || []) {
    const result = applySpatialRelation(out, rel, ctx);
    if (result) solved.push(result);
  }
  groundConform(out, ctx);
  spreadUnanchoredObjects(out);
  return { objects: out, solved };
}

export function applySpatialRelation(objects, rel, ctx = {}) {
  if (!rel || !rel.kind) return null;
  const from = objectForRelationTerm(objects, rel.from);
  const to = objectForRelationTerm(objects, rel.to);
  if (rel.kind === 'with') {
    const anchor = from || to;
    if (!anchor) return null;
    placeCompanion(objects, anchor);
    return solved(rel, anchor, null, 'companion-cluster');
  }
  if (!from || !to) return null;
  const toPos = to.layout?.position || [0, 0, 0];
  if (rel.kind === 'around') {
    const radius = ringRadius(from, to);
    from.layout.position = [toPos[0], toPos[1], toPos[2]];
    from.layout.positions = ringPositions(toPos, radius, copyCount(from));
    from.layout.spread = 0;
    from.layout.anchor = `around:${to.kind}`;
    from.layout.reasons.push('spatial:around');
    return solved(rel, from, to, `ring:${radius}`);
  }
  const offset = RELATION_OFFSETS[rel.kind];
  if (!offset) return null;
  const lift = rel.kind === 'on' && /bridge|cliff|ridge|hill|mountain|platform|table|chair|roof/.test(String(rel.to)) ? 1.05 : offset[1];
  from.layout.position = [
    Number((toPos[0] + offset[0]).toFixed(2)),
    Number((Math.max(0, toPos[1] + lift)).toFixed(2)),
    Number((toPos[2] + offset[2]).toFixed(2)),
  ];
  const anchorKind = rel.kind === 'in_front_of' ? 'front' : rel.kind;
  from.layout.anchor = `${anchorKind}:${to.kind}`;
  from.layout.reasons.push(`spatial:${rel.kind}`);
  if ((rel.kind === 'above' || rel.kind === 'over') && !from.modifiers.includes('floating')) from.modifiers.push('floating');
  return solved(rel, from, to, 'offset');
}

export function objectForRelationTerm(objects, term) {
  const s = String(term || '').toLowerCase().replace(/_/g, ' ').trim();
  if (!s) return null;
  let best = null;
  let bestScore = 0;
  for (const obj of objects || []) {
    const candidates = [
      [obj.id, 95],
      [obj.semanticObjectId, 92],
      [obj.sourceConcept, 86],
      [obj.kind, 82],
      [obj.label, 75],
      [obj.assembly, 52],
      [obj.subkind, 48],
      [obj.phrase, 30],
      ...(obj.conceptPath || []).map((p) => [p, 40]),
    ];
    for (const [raw, weight] of candidates) {
      if (!raw) continue;
      const label = String(raw).toLowerCase().replace(/[_:.]+/g, ' ').trim();
      if (!label) continue;
      let score = 0;
      if (s === label) score = weight + 40;
      else if (label.endsWith(` ${s}`) || s.endsWith(` ${label}`)) score = weight + 24;
      else if (s.includes(label)) score = weight + Math.min(14, label.length / 2);
      else if (label.includes(s)) score = weight * 0.48;
      if (score > bestScore) {
        bestScore = score;
        best = obj;
      }
    }
  }
  return best;
}

function groundConform(objects, ctx) {
  const heightFn = typeof ctx.heightFn === 'function' ? ctx.heightFn : null;
  for (const obj of objects) {
    if (!obj.layout?.position || obj.modifiers?.includes('floating')) continue;
    if (/^(above|over):/.test(String(obj.layout.anchor || ''))) continue;
    const [x, y, z] = obj.layout.position;
    const ground = heightFn ? heightFn(x, z) : 0;
    if (y < ground) obj.layout.position = [x, Number(ground.toFixed(2)), z];
  }
}

function spreadUnanchoredObjects(objects) {
  for (let i = 0; i < objects.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = objects[i];
      const b = objects[j];
      if (isProtected(a) || isProtected(b)) continue;
      const ap = a.layout?.position || [0, 0, 0];
      const bp = b.layout?.position || [0, 0, 0];
      if (Math.abs(ap[1] - bp[1]) > 1.2 || Math.hypot(ap[0] - bp[0], ap[2] - bp[2]) >= 1.55) continue;
      a.layout.position = [
        Number((ap[0] + 2.4 + (i % 2) * 0.9).toFixed(2)),
        ap[1],
        Number((ap[2] + 1.15).toFixed(2)),
      ];
      a.layout.reasons.push('spatial:collision-spread');
    }
  }
}

function placeCompanion(objects, anchor) {
  const ap = anchor.layout?.position || [0, 0, 0];
  let ordinal = 1;
  for (const obj of objects) {
    if (obj === anchor || /^(above|over|under|below|on|inside|front|behind|around|beside|near):/.test(String(obj.layout?.anchor || ''))) continue;
    const role = obj.layout?.role || '';
    if (!['room-prop', 'actor', 'vehicle', 'prop'].includes(role)) continue;
    obj.layout.position = [
      Number((ap[0] + ordinal * 2.45).toFixed(2)),
      ap[1],
      Number((ap[2] + (ordinal % 2 ? 1.35 : -1.35)).toFixed(2)),
    ];
    obj.layout.anchor = `with:${anchor.kind}`;
    obj.layout.reasons.push('spatial:with');
    ordinal++;
  }
}

function ringRadius(from, to) {
  if (from.kind === 'moat') return 6.2;
  if (from.kind === 'wall') return 5.3;
  if (from.kind === 'market') return to.kind === 'fountain' ? 4.2 : 5.0;
  if (from.kind === 'chair') return 3.2;
  return 3.6;
}

function copyCount(obj) {
  if (obj.kind === 'market') return 4;
  if (obj.kind === 'wall') return 4;
  if (obj.kind === 'chair') return Math.max(4, Math.min(12, obj.count || 6));
  return Math.max(1, Math.min(8, obj.count || 1));
}

function ringPositions(center, radius, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push([
      Number((center[0] + Math.cos(a) * radius).toFixed(2)),
      center[1],
      Number((center[2] + Math.sin(a) * radius).toFixed(2)),
    ]);
  }
  return out;
}

function isProtected(obj) {
  const anchor = String(obj?.layout?.anchor || '');
  return /^(around|front|behind|on|inside|above|over|under|below):/.test(anchor)
    || Array.isArray(obj?.layout?.positions);
}

function solved(rel, from, to, method) {
  return {
    solverVersion: SPATIAL_CONSTRAINT_SOLVER_VERSION,
    relation: rel.kind,
    from: from?.kind || rel.from || null,
    to: to?.kind || rel.to || null,
    method,
  };
}
