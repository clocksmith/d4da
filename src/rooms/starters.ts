import catalog from './starter-catalog.json';
import { digestBytes } from '../lib/signed-record';
import { boundedFetch, EIA_DESCRIPTOR, loadEiaSource } from './eia';
import type { RoomService } from './room';
import type { ObservationRevision, StreamDescriptor } from './types';

export interface StarterRoom {
  id: string; title: string; category: string; question: string; color: string;
  season: number; horizon: number; description: string; descriptor: StreamDescriptor;
  preview: number[]; first: string; last: string;
}
export const STARTER_ROOMS: StarterRoom[] = [{
  id: 'eia', title: 'Natural gas storage', category: 'Energy', color: '#daf902',
  question: 'What will the next EIA release report for the weekly Lower 48 storage change?',
  season: 52, horizon: 1, descriptor: EIA_DESCRIPTOR, preview: [], first: '', last: '',
  description: 'Weekly storage change. Revised history; historical release instants are unknown.',
}, ...catalog.map(entry => ({ ...entry, descriptor: { ...entry.descriptor, kind: 'observation' as const } }))];

export type StarterSource = { rows: Omit<ObservationRevision, 'id' | 'supersedes'>[]; raw: Uint8Array; label: string };

/** Exact same captured observations supply previews, rooms, and explorer examples. */
export async function loadStarterSource(id: string, signal?: AbortSignal): Promise<StarterSource> {
  if (id === 'eia') return loadEiaSource(signal);
  const entry = catalog.find(candidate => candidate.id === id);
  if (!entry) throw new Error('Unknown starter room');
  const [bytes, raw] = await Promise.all([
    boundedFetch(entry.path, 500_000, signal), boundedFetch(entry.sourcePath, 2_000_000, signal),
  ]);
  if (await digestBytes(bytes) !== entry.hash || await digestBytes(raw) !== entry.sourceHash) throw new Error('Starter source digest mismatch');
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (data.schema !== 'd4da.starter-series/v1' || data.sourceHash !== entry.sourceHash || !Array.isArray(data.rows) || data.rows.length !== entry.count) {
    throw new Error('Invalid starter source');
  }
  // Only bytes matching the compiled manifest enter this typed contract. The
  // offline derivation and RoomService independently validate rows/calendar.
  return { rows: data.rows, raw, label: 'Captured ' + entry.capturedAt + '. ' + entry.description };
}

export async function openStarterRoom(service: RoomService, starter: StarterRoom, signal?: AbortSignal) {
  const source = await loadStarterSource(starter.id, signal);
  signal?.throwIfAborted();
  const created = await service.create({ title: starter.title, question: starter.question,
    target: { streamId: starter.descriptor.id, unit: starter.descriptor.unit,
      stepMs: starter.descriptor.stepMs!, season: starter.season, horizon: starter.horizon, outcomeRule: 'first-published' } });
  await service.publish(created.room.payload.id, starter.descriptor, source.rows, {
    via: 'source', sourceArtifact: source.raw, sourceReleaseLabel: source.label, chunkBytes: 16 * 1024,
  });
  return created;
}
