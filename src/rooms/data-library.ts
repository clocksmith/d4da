import presets from './comparison-presets.json';
import { digestBytes } from '../lib/signed-record';
import { allowed, currentPolicy, rightsAllow } from './policy';
import { readVersionRows, type RoomService } from './room';
import { loadStarterSource, STARTER_ROOMS, type StarterRoom } from './starters';
import type { RoomState, StreamDescriptor } from './types';

export const COMPARISON_ROOMS = presets;
export type ComparisonRoom = typeof presets[number];
export type DataChoice = { kind: 'starter'; starter: StarterRoom }
  | { kind: 'local'; roomId: string; streamId: string };

export function observationStreams(room: RoomState): StreamDescriptor[] {
  const descriptors = new Map<string, StreamDescriptor>();
  for (const version of room.versions) {
    if (version.payload.descriptor.kind === 'observation') {
      descriptors.set(version.payload.descriptor.id, version.payload.descriptor);
    }
  }
  return [...descriptors.values()];
}

export function localReuseProblem(room: RoomState, descriptor: StreamDescriptor, keyId: string): string | null {
  if (!allowed(room, keyId, 'read')) return 'Room read permission is unavailable or expired';
  if (descriptor.rights.expiresAt && Date.parse(descriptor.rights.expiresAt) <= Date.now()) return 'Source permission has expired';
  if (room.room.payload.owner !== keyId && !rightsAllow(descriptor.rights, 'share')) {
    return 'This source does not grant reuse outside its original room';
  }
  return null;
}

export async function addLibraryData(service: RoomService, destinationId: string, choice: DataChoice, signal?: AbortSignal) {
  const destination = await service.get(destinationId);
  if (!allowed(destination, service.identity.keyId, 'contribute')) throw new Error('Room contribution permission is required');
  const streamId = choice.kind === 'starter' ? choice.starter.descriptor.id : choice.streamId;
  if (destination.versions.some(version => version.payload.descriptor.id === streamId)) {
    throw new Error('This stream is already in the room. Use its existing update workflow instead.');
  }
  if (choice.kind === 'starter') {
    const source = await loadStarterSource(choice.starter.id, signal);
    signal?.throwIfAborted();
    await service.publish(destinationId, choice.starter.descriptor, source.rows, {
      via: 'source', sourceArtifact: source.raw, sourceReleaseLabel: source.label, chunkBytes: 16 * 1024,
    });
    return;
  }

  const origin = await service.get(choice.roomId);
  const descriptor = observationStreams(origin).find(stream => stream.id === choice.streamId);
  if (!descriptor) throw new Error('The selected observation stream is no longer available');
  const problem = localReuseProblem(origin, descriptor, service.identity.keyId);
  if (problem) throw new Error(problem);
  const versions = origin.versions.filter(version => version.payload.descriptor.id === choice.streamId)
    .sort((left, right) => left.payload.sequence - right.payload.sequence);

  // Read all source bytes before publishing. Exact decimals and release precision
  // survive copying; acquisition in the destination happens now.
  const prepared = [];
  for (const version of versions) {
    signal?.throwIfAborted();
    const denied = localReuseProblem(origin, version.payload.descriptor, service.identity.keyId);
    if (denied) throw new Error(denied);
    if (!rightsAllow(version.payload.descriptor.rights, 'share')
      && (destination.room.payload.owner !== service.identity.keyId || currentPolicy(destination).payload.visibility !== 'local')) {
      throw new Error('Data without redistribution permission can only be copied into your own local room');
    }
    const rows = await readVersionRows(version, service.store);
    const hash = version.payload.sourceArtifactHash;
    const raw = hash ? await service.store.getBytes(hash) : null;
    if (hash && (!raw || await digestBytes(raw) !== hash)) throw new Error('The original source artifact is missing or damaged');
    const receipt = new TextEncoder().encode(JSON.stringify({
      schema: 'd4da.local-stream-copy/v1', room: origin.room, version,
      acquisition: origin.acquisitions.find(entry => entry.versionHash === version.recordHash) ?? null,
      rows,
    }));
    prepared.push({ version, rows, raw: raw ?? receipt });
  }
  signal?.throwIfAborted();
  for (const { version, rows, raw } of prepared) {
    await service.publish(destinationId, version.payload.descriptor,
      rows.map(({ id: _id, supersedes: _supersedes, ...row }) => row), {
        via: 'file', sourceArtifact: raw, correctReleaseMetadata: true, chunkBytes: 16 * 1024,
        sourceReleaseLabel: 'Local copy from room ' + origin.room.payload.id + ', version ' + version.recordHash
          + '. Acquired in this room on import. ' + (version.payload.sourceReleaseLabel ?? 'Original release time is unknown.'),
      });
  }
}

export async function openComparisonRoom(service: RoomService, preset: ComparisonRoom, signal?: AbortSignal) {
  const entries = preset.streams.map(id => {
    const starter = STARTER_ROOMS.find(entry => entry.id === id);
    if (!starter) throw new Error('Unknown comparison stream: ' + id);
    return starter;
  });
  const target = entries.find(entry => entry.id === preset.target);
  if (!target || !target.descriptor.stepMs) throw new Error('A regular forecast target is required');
  const sources = [];
  for (const starter of entries) sources.push({ starter, source: await loadStarterSource(starter.id, signal) });
  signal?.throwIfAborted();
  const created = await service.create({ title: preset.title, question: preset.question,
    target: { streamId: target.descriptor.id, unit: target.descriptor.unit, stepMs: target.descriptor.stepMs,
      season: target.season, horizon: target.horizon, outcomeRule: 'first-published' } });
  // Finish local publications once creation starts. A fetch cancellation cannot
  // strand an empty room; storage failures retain any already committed history.
  for (const { starter, source } of sources) {
    await service.publish(created.room.payload.id, starter.descriptor, source.rows, {
      via: 'source', sourceArtifact: source.raw, sourceReleaseLabel: source.label, chunkBytes: 16 * 1024,
    });
  }
  return created;
}
