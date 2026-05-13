import { fnv1a32 } from './semantic-features.js';

export const WORLD_EVENT_GRAPH_VERSION = 'grid.event-graph.v1';

const ACTION_PATTERNS = [
  { id: 'chase', kind: 'chasing', re: /\b(chas(?:e|es|ing)|pursu(?:e|es|ing)|follow(?:s|ing)?)\b/ },
  { id: 'strike', kind: 'strike', re: /\b(strik(?:e|es|ing)|hit(?:s|ting)?|bolt(?:s)?|lightning)\b/ },
  { id: 'wait', kind: 'waiting', re: /\b(wait(?:s|ing)?|queue(?:s|ing)?|standing in line)\b/ },
  { id: 'fly', kind: 'flying', re: /\b(fl(?:y|ies|ying)|hover(?:s|ing)?|soar(?:s|ing)?)\b/ },
  { id: 'burn', kind: 'burning', re: /\b(burn(?:s|ing)?|on fire|ablaze)\b/ },
];

export function buildEventGraph(intentText = '', objects = [], relations = [], features = {}) {
  const lower = String(intentText || '').toLowerCase();
  const events = [];
  const edges = [];
  for (const action of ACTION_PATTERNS) {
    if (!action.re.test(lower)) continue;
    const participants = participantsForAction(action.kind, lower, objects, relations, features);
    const id = `event:${action.kind}:${hashId(`${lower}|${action.kind}|${participants.map((p) => p.objectId).join('|')}`)}`;
    events.push({
      id,
      action: action.kind,
      label: labelForAction(action.kind, participants),
      participants,
      visualPlan: visualPlanForAction(action.kind, participants, features),
    });
    for (const participant of participants) {
      edges.push({ from: id, to: participant.objectId, relation: participant.role === 'target' ? 'targetOf' : 'partOf' });
    }
  }
  return {
    version: 1,
    graphVersion: WORLD_EVENT_GRAPH_VERSION,
    id: `events_${hashId(`${lower}|${events.map((e) => e.id).join('|')}`)}`,
    events,
    edges,
    coverage: {
      eventCount: events.length,
      groundedParticipantCount: events.reduce((sum, event) => sum + event.participants.filter((p) => p.objectId).length, 0),
      ungroundedActions: events.filter((event) => !event.participants.length).map((event) => event.action),
    },
  };
}

export function validateEventGraph(graph) {
  const errors = [];
  if (!graph || typeof graph !== 'object') errors.push('event graph must be an object');
  if (graph?.graphVersion !== WORLD_EVENT_GRAPH_VERSION) errors.push(`graphVersion must be ${WORLD_EVENT_GRAPH_VERSION}`);
  if (!Array.isArray(graph?.events)) errors.push('events must be an array');
  if (!Array.isArray(graph?.edges)) errors.push('edges must be an array');
  for (const [index, event] of (graph?.events || []).entries()) {
    if (!event.id) errors.push(`events[${index}].id missing`);
    if (!event.action) errors.push(`events[${index}].action missing`);
    if (!Array.isArray(event.participants)) errors.push(`events[${index}].participants must be an array`);
  }
  return { ok: errors.length === 0, errors };
}

function participantsForAction(kind, lower, objects, relations, features) {
  if (kind === 'chasing') {
    const actor = findByAssembly(objects, 'creature') || findByRole(objects, 'actor') || findByToken(objects, lower, ['dragon', 'wolf', 'person', 'creature']);
    const target = findByAssembly(objects, 'vehicle') || findByToken(objects, lower, ['bus', 'car', 'train', 'airplane', 'person']);
    return compactParticipants([
      participant(actor, 'actor'),
      participant(target && target !== actor ? target : null, 'target'),
    ]);
  }
  if (kind === 'strike') {
    const target = findByAssembly(objects, 'tower') || findByKind(objects, ['tower', 'castle', 'building', 'tree']);
    return compactParticipants([
      participant(null, 'source', 'lightning'),
      participant(target, 'target'),
    ]);
  }
  if (kind === 'waiting') {
    const actor = findByToken(objects, lower, ['people', 'person', 'crowd']) || findByAssembly(objects, 'creature');
    const target = findByKind(objects, ['station', 'airport', 'terminal', 'bus', 'train']) || findByAssembly(objects, 'terminal');
    return compactParticipants([
      participant(actor, 'actor'),
      participant(target, 'location'),
    ]);
  }
  if (kind === 'flying') {
    const actor = findByAssembly(objects, 'vehicle') || findByAssembly(objects, 'creature') || findByToken(objects, lower, ['island', 'door']);
    return compactParticipants([participant(actor, 'actor')]);
  }
  if (kind === 'burning') {
    const target = findByKind(objects, ['building', 'forest', 'tree', 'castle']) || objects[0] || null;
    return compactParticipants([participant(target, 'target')]);
  }
  return [];
}

function visualPlanForAction(kind, participants, features) {
  if (kind === 'chasing') return { motionBeats: ['pursuit-line', 'offset-target'], particles: ['dust'], lightCue: null };
  if (kind === 'strike') return { motionBeats: ['impact'], particles: ['sparks'], lightCue: 'lightning-flash', features: { hasLightning: true, hasStorm: true } };
  if (kind === 'waiting') return { motionBeats: ['stationary-cluster'], particles: [], lightCue: 'ambient' };
  if (kind === 'flying') return { motionBeats: ['hover'], particles: ['mist-trail'], lightCue: null };
  if (kind === 'burning') return { motionBeats: ['flicker'], particles: ['smoke', 'embers'], lightCue: 'fire-glow', features: { hasFire: true } };
  return { motionBeats: [], particles: [], lightCue: null };
}

function labelForAction(kind, participants) {
  const actor = participants.find((p) => p.role === 'actor')?.kind || kind;
  const target = participants.find((p) => p.role === 'target')?.kind || participants.find((p) => p.role === 'location')?.kind || '';
  return [actor, kind, target].filter(Boolean).join(' ');
}

function participant(obj, role, fallbackKind = null) {
  if (!obj && !fallbackKind) return null;
  return {
    role,
    objectId: obj?.semanticObjectId || obj?.id || null,
    kind: obj?.kind || fallbackKind,
    grounded: !!obj,
  };
}

function compactParticipants(items) {
  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (!item) continue;
    const key = `${item.role}:${item.objectId || item.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function findByAssembly(objects, assembly) {
  return objects.find((obj) => obj.assembly === assembly) || null;
}

function findByRole(objects, role) {
  return objects.find((obj) => obj.layout?.role === role) || null;
}

function findByKind(objects, kinds) {
  const set = new Set(kinds);
  return objects.find((obj) => set.has(obj.kind)) || null;
}

function findByToken(objects, lower, tokens) {
  for (const token of tokens) {
    if (!lower.includes(token)) continue;
    const hit = objects.find((obj) => String(obj.kind || '').includes(token) || String(obj.phrase || '').includes(token));
    if (hit) return hit;
  }
  return null;
}

function hashId(value) {
  return fnv1a32(String(value || '')).toString(16).padStart(8, '0');
}
