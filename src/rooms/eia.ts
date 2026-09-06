import { digestBytes } from '../lib/signed-record';
import fixture from './eia-fixture.json';
import { RoomService } from './room';
import type { ObservationRevision, StreamDescriptor } from './types';

export const EIA_STREAM = 'eia:lower48:weekly-net-change';
import { EIA_SOURCE_PATH } from './source-requests';
export { EIA_CURRENT_URL, EIA_SOURCE_PATH } from './source-requests';
export const EIA_DESCRIPTOR: StreamDescriptor = {
  id: EIA_STREAM, name: 'U.S. Lower 48 natural gas storage change', kind: 'observation', unit: 'Bcf',
  calendar: 'EIA reporting week ending Friday; release calendar America/New_York', stepMs: 7 * 86400000,
  dimensions: { geography: 'U.S. Lower 48', measure: 'weekly-net-change' },
  rights: { sourceUrl: 'https://ir.eia.gov/ngs/', licenseUrl: 'https://www.eia.gov/about/copyrights_reuse.php',
    attribution: 'U.S. Energy Information Administration, Weekly Natural Gas Storage Report',
    share: true, execute: true, derivatives: true, expiresAt: null },
};

export async function createEiaRoom(service: RoomService) {
  return service.create({ title: 'Natural gas storage', question: 'What will the next EIA release report for the weekly Lower 48 storage change?',
    target: { streamId: EIA_STREAM, unit: 'Bcf', horizon: 1, stepMs: 7 * 86400000, season: 52, outcomeRule: 'first-published' } });
}

export async function boundedFetch(url: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]), credentials: 'omit', cache: 'no-store' });
  if (!response.ok) throw new Error('Source returned HTTP ' + response.status);
  if (Number(response.headers.get('Content-Length')) > maxBytes || !response.body) throw new Error('Source size/body rejected');
  return boundedResponse(response, maxBytes);
}

export async function boundedResponse(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.ok || Number(response.headers.get('Content-Length')) > maxBytes || !response.body) {
    await response.body?.cancel();
    throw new Error('Source response rejected: HTTP ' + response.status);
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > maxBytes) throw new Error('Source byte limit exceeded');
      parts.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

export async function loadEiaSource(signal?: AbortSignal) {
  const bytes = await boundedFetch(fixture.path, 500_000, signal);
  if (await digestBytes(bytes) !== fixture.hash) throw new Error('EIA transformed history differs from the qualified fixture');
  const history = JSON.parse(new TextDecoder().decode(bytes)) as {
    schema: string; sourceArtifactUrl: string; sourceArtifactHash: string; releaseLabel: string;
    rows: Omit<ObservationRevision, 'id' | 'supersedes'>[];
  };
  if (history.schema !== 'd4da.eia-storage-history/v1' || history.sourceArtifactUrl !== '/room-data/eia-ngshistory.xls') {
    throw new Error('Unsupported EIA history manifest');
  }
  const raw = await boundedFetch(history.sourceArtifactUrl, 2_000_000, signal);
  if (history.sourceArtifactHash !== fixture.sourceArtifactHash || await digestBytes(raw) !== fixture.sourceArtifactHash) throw new Error('EIA source artifact digest mismatch');
  return { rows: history.rows, raw, label: history.releaseLabel };
}

export async function loadEiaHistory(service: RoomService, roomId: string, signal?: AbortSignal) {
  const history = await loadEiaSource(signal);
  return service.publish(roomId, EIA_DESCRIPTOR, history.rows, { via: 'source', sourceArtifact: history.raw,
    sourceReleaseLabel: history.label, chunkBytes: 16 * 1024 });
}

export function parseEiaRelease(bytes: Uint8Array): { rows: Omit<ObservationRevision, 'id' | 'supersedes'>[]; label: string } {
  const release = JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, ''));
  const series = release.series?.find((s: { series_id?: string }) => s.series_id === 'png.nw2_epg0_swo_r48_bcf.w');
  const netChange = series?.calculated?.net_change;
  if (release.release_name !== 'Weekly Natural Gas Storage Report' || release.periodicity !== 'weekly' ||
      !/^\d{4}-\d\d-\d\d$/.test(release.current_week) || !Number.isFinite(netChange) ||
      series?.units !== 'billion cubic feet') throw new Error('EIA release schema or units changed');
  // EIA's JSON release_date currently carries 00:00:00; do not call that a
  // verified release instant. Keep it as a label until calendar evidence is pinned.
  return { label: String(release.release_date), rows: [{ eventTime: release.current_week + 'T00:00:00.000Z',
    value: String(netChange), quality: 'reported', sourceRelease: null, releasePrecision: 'unknown' }] };
}

export async function refreshEia(service: RoomService, roomId: string, signal?: AbortSignal) {
  const bytes = await boundedFetch(EIA_SOURCE_PATH, 100_000, signal);
  const release = parseEiaRelease(bytes);
  return service.publish(roomId, EIA_DESCRIPTOR, release.rows, { via: 'source', sourceArtifact: bytes, sourceReleaseLabel: release.label });
}
