import { canonicalize, digestBytes } from '../lib/signed-record';
import catalog from './starter-catalog.json';
import { STARTER_ROOMS } from './starters';
import { boundedResponse, refreshEia } from './eia';
import { parseSourcePairs, sourceRows } from './source-data';
import { sourceRequest } from './source-requests';
import { requireAllowed } from './policy';
import type { RoomService } from './room';
import type { RoomState } from './types';

/** A matching name or imported source URL cannot opt a room into fetching. */
export function roomSource(room: RoomState) {
  const starter = STARTER_ROOMS.find(entry => entry.descriptor.id === room.room.payload.target.streamId);
  const descriptor = room.versions.filter(version => version.payload.descriptor.id === starter?.descriptor.id).at(-1)?.payload.descriptor;
  return starter && descriptor && canonicalize(descriptor) === canonicalize(starter.descriptor) ? starter : undefined;
}

async function acquireRoomSource(service: RoomService, id: string, signal?: AbortSignal) {
  const room = await service.get(id), starter = roomSource(room);
  requireAllowed(room, service.identity.keyId, 'contribute');
  if (!starter) throw new Error('This stream has no configured source connector');
  signal?.throwIfAborted();
  if (starter.id === 'eia') return refreshEia(service, id, signal);
  const entry = catalog.find(entry => entry.id === starter.id);
  if (!entry) throw new Error('Unknown starter source');
  const request = sourceRequest(starter.id);
  const response = await fetch(request.path, { signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]), credentials: 'omit', cache: 'no-store' });
  const raw = await boundedResponse(response, request.maxBytes);
  const fetchedAt = response.headers.get('X-D4DA-Source-Fetched-At');
  const through = response.headers.get('X-D4DA-Source-Through');
  const url = response.headers.get('X-D4DA-Source-URL');
  const hash = await digestBytes(raw);
  if (!fetchedAt || !Number.isFinite(Date.parse(fetchedAt)) || Date.parse(fetchedAt) > Date.now() + 60000 || Date.now() - Date.parse(fetchedAt) > 600000 ||
      url !== sourceRequest(starter.id, Date.parse(fetchedAt)).url || through !== sourceRequest(starter.id, Date.parse(fetchedAt)).through || hash !== response.headers.get('X-D4DA-Source-Hash')) throw new Error('Source receipt identity, freshness or digest mismatch');
  const rows = sourceRows(entry, parseSourcePairs(entry, raw), through!);
  signal?.throwIfAborted();
  return service.publish(id, starter.descriptor, rows, { via: 'source', sourceArtifact: raw,
    sourceReleaseLabel: 'Retrieved ' + fetchedAt + ' from ' + url + '. ' + entry.description });
}

export async function refreshRoomSource(service: RoomService, id: string, signal?: AbortSignal) {
  try { return await acquireRoomSource(service, id, signal); }
  catch (error) {
    if (!signal?.aborted) {
      try { await service.recordFailure(id, 'source-refresh', error); }
      catch (recordError) { throw new AggregateError([error, recordError], 'Source update failed and its failure could not be retained'); }
    }
    throw error;
  }
}
