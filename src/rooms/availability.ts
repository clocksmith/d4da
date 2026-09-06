import { requireInstant, type Acquisition, type DeclaredAvailability, type RoomState } from './types';

/** These are signed issuer declarations when embedded in a run, not an external clock attestation. */
export function freezeAvailability(state: RoomState, cutoff: string): DeclaredAvailability[] {
  const earliest = new Map<string, string>();
  for (const a of state.acquisitions) if (a.committedAt <= cutoff && (!earliest.has(a.versionHash) || a.committedAt < earliest.get(a.versionHash)!)) {
    earliest.set(a.versionHash, a.committedAt);
  }
  return state.versions.filter(version => version.payload.publishedAt <= cutoff).flatMap(version => {
    const committedAt = earliest.get(version.recordHash);
    return committedAt ? [{ versionHash: version.recordHash, committedAt }] : [];
  }).sort((a, b) => a.versionHash.localeCompare(b.versionHash));
}

export function withDeclaredAvailability(state: RoomState, availability: DeclaredAvailability[], cutoff: string): RoomState {
  if (!Array.isArray(availability) || availability.length > 100000 || new Set(availability.map(a => a.versionHash)).size !== availability.length) {
    throw new Error('Invalid frozen availability inventory');
  }
  const versions = new Map(state.versions.map(version => [version.recordHash, version]));
  for (const acquisition of availability) {
    requireInstant(acquisition.committedAt);
    const version = versions.get(acquisition.versionHash);
    if (!version || acquisition.committedAt < version.payload.publishedAt || acquisition.committedAt > cutoff) throw new Error('Impossible frozen version availability');
  }
  return { ...state, acquisitions: availability.map(acquisition => ({ ...acquisition, receiver: 'declared-by-run-issuer', via: 'file' as const })) };
}

/** Receiving bytes creates a local acquisition, while preserving original raw-source attribution. */
export function receiveAcquisitions(incoming: RoomState, receiver: string, via: 'file' | 'peer',
  previous: Acquisition[] = [], committedAt = new Date().toISOString()): Acquisition[] {
  const received = [...previous];
  const versions = new Set(received.map(a => a.versionHash));
  const sources = new Set(received.filter(a => a.sourceArtifactHash).map(a => a.versionHash + ':' + a.sourceArtifactHash));
  for (const version of incoming.versions) if (!versions.has(version.recordHash)) {
    received.push({ versionHash: version.recordHash, receiver, via, committedAt });
    versions.add(version.recordHash);
  }
  for (const acquisition of incoming.acquisitions) if (acquisition.sourceArtifactHash &&
    !sources.has(acquisition.versionHash + ':' + acquisition.sourceArtifactHash)) {
    received.push({ ...acquisition, receiver, via, committedAt, sourceAcquisition: acquisition.sourceAcquisition ?? {
      receiver: acquisition.receiver, via: acquisition.via, committedAt: acquisition.committedAt } });
    sources.add(acquisition.versionHash + ':' + acquisition.sourceArtifactHash);
  }
  return received;
}
