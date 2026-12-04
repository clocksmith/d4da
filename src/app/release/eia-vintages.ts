/**
 * Bundled EIA Lower 48 natural gas storage point-in-time specimen editions,
 * async 585-week revised baseline spine loader (for seasonal context only),
 * upcoming Thursday release cutoff scheduling, and local vintage persistence.
 */

import type { StoredCallRecord, VintageObservation, VintageSnapshot } from './types';

const VINTAGES_STORAGE_KEY = 'd4da.release.vintages.v1';

const BASE_HISTORY_2026: readonly VintageObservation[] = [
  { weekEnding: '2026-05-15', value: 101 },
  { weekEnding: '2026-05-22', value: 92 },
  { weekEnding: '2026-05-29', value: 95 },
  { weekEnding: '2026-06-05', value: 108 },
  { weekEnding: '2026-06-12', value: 73 },
  { weekEnding: '2026-06-19', value: 76 },
  { weekEnding: '2026-06-26', value: 87 },
  { weekEnding: '2026-07-03', value: 61 },
  { weekEnding: '2026-07-10', value: 41 },
  { weekEnding: '2026-07-17', value: 32 },
  { weekEnding: '2026-07-24', value: 28 },
];

export const EIA_SPECIMEN_VINTAGES: readonly VintageSnapshot[] = [
  {
    id: 'eia-2026-08-13',
    seriesId: 'eia-natgas',
    releaseDate: '2026-08-13',
    releaseInstant: '2026-08-13T14:30:00.000Z',
    label: '2026-08-13 edition (Wk 2026-08-07)',
    kind: 'archived-release',
    origin: 'specimen',
    isPointInTime: true,
    sourceUrl: 'https://ir.eia.gov/ngs/wngsr.json',
    sourceArtifactHash: null,
    provenanceNote:
      'Bundled walkthrough snapshot illustrating initial prints before August revisions; click Refresh EIA to capture live origin bytes.',
    observations: [
      ...BASE_HISTORY_2026,
      { weekEnding: '2026-07-31', value: 31 },
      { weekEnding: '2026-08-07', value: 38 },
    ],
  },
  {
    id: 'eia-2026-08-20',
    seriesId: 'eia-natgas',
    releaseDate: '2026-08-20',
    releaseInstant: '2026-08-20T14:30:00.000Z',
    label: '2026-08-20 edition (Wk 2026-08-14)',
    kind: 'archived-release',
    origin: 'specimen',
    isPointInTime: true,
    sourceUrl: 'https://ir.eia.gov/ngs/wngsr.json',
    sourceArtifactHash: null,
    provenanceNote:
      'Bundled walkthrough snapshot illustrating initial prints (+13 Bcf for 2026-08-14); click Refresh EIA to capture live origin bytes.',
    observations: [
      ...BASE_HISTORY_2026,
      { weekEnding: '2026-07-31', value: 31 },
      { weekEnding: '2026-08-07', value: 38 },
      { weekEnding: '2026-08-14', value: 13 },
    ],
  },
  {
    id: 'eia-2026-08-27',
    seriesId: 'eia-natgas',
    releaseDate: '2026-08-27',
    releaseInstant: '2026-08-27T14:30:00.000Z',
    label: '2026-08-27 edition (Wk 2026-08-21)',
    kind: 'archived-release',
    origin: 'specimen',
    isPointInTime: true,
    sourceUrl: 'https://ir.eia.gov/ngs/wngsr.json',
    sourceArtifactHash: null,
    provenanceNote:
      'Bundled walkthrough snapshot showing 2026-08-07 revised (38 -> 36) as known on Aug 27; click Refresh EIA to capture live origin bytes.',
    observations: [
      ...BASE_HISTORY_2026,
      { weekEnding: '2026-07-31', value: 31 },
      { weekEnding: '2026-08-07', value: 36 },
      { weekEnding: '2026-08-14', value: 14 },
      { weekEnding: '2026-08-21', value: 15 },
    ],
  },
  {
    id: 'eia-2026-09-03',
    seriesId: 'eia-natgas',
    releaseDate: '2026-09-03',
    releaseInstant: '2026-09-03T14:30:00.000Z',
    label: '2026-09-03 edition (Wk 2026-08-28)',
    kind: 'archived-release',
    origin: 'specimen',
    isPointInTime: true,
    sourceUrl: 'https://ir.eia.gov/ngs/wngsr.json',
    sourceArtifactHash: null,
    provenanceNote:
      'Bundled walkthrough snapshot aligned to EIA history as of Sept 3, 2026 (+30 Bcf); click Refresh EIA to capture live origin bytes.',
    observations: [
      ...BASE_HISTORY_2026,
      { weekEnding: '2026-07-31', value: 33 },
      { weekEnding: '2026-08-07', value: 36 },
      { weekEnding: '2026-08-14', value: 16 },
      { weekEnding: '2026-08-21', value: 15 },
      { weekEnding: '2026-08-28', value: 30 },
    ],
  },
];

export const EIA_SPECIMEN_CALL: StoredCallRecord = {
  id: 'specimen-2026-08-28',
  proofTier: 'specimen',
  verified: false,
  proofSummary: 'Specimen example call — not a server-issued receipt',
  payload: {
    seriesId: 'eia-natgas',
    targetWeek: '2026-08-28',
    releaseCutoffAt: '2026-09-03T14:30:00.000Z',
    point: 25,
    low: 19,
    high: 31,
    note: 'Late-August cooling demand kept injections modest',
    clientCreatedAt: '2026-09-02T18:10:00.000Z',
  },
};

export {
  canonicalReleaseCutoff,
  formatCountdown,
  nextUpcomingEiaRelease,
  type CanonicalReleaseSlot,
} from './eia-calendar';

export interface ServerVintagesResponse {
  readonly vintages: VintageSnapshot[];
  readonly durable: boolean;
  readonly backend: string;
  readonly latestCapturedAt: string | null;
}

export async function loadServerVintages(
  fetchImpl: typeof fetch = fetch,
  baseUrl = '',
): Promise<ServerVintagesResponse> {
  try {
    const prefix = baseUrl.replace(/\/$/, '');
    const resp = await fetchImpl(`${prefix}/api/vintages/eia-natgas`, {
      cache: 'no-store',
    });
    if (!resp.ok) {
      return { vintages: [], durable: false, backend: 'unavailable', latestCapturedAt: null };
    }
    const data = (await resp.json()) as Partial<ServerVintagesResponse>;
    const list = Array.isArray(data.vintages)
      ? data.vintages.filter(
          (v): v is VintageSnapshot =>
            typeof v === 'object' &&
            v !== null &&
            v.isPointInTime === true &&
            v.kind !== 'latest-revised-baseline' &&
            Array.isArray(v.observations),
        )
      : [];
    return {
      vintages: list,
      durable: Boolean(data.durable),
      backend: typeof data.backend === 'string' ? data.backend : 'memory',
      latestCapturedAt: typeof data.latestCapturedAt === 'string' ? data.latestCapturedAt : null,
    };
  } catch {
    return { vintages: [], durable: false, backend: 'offline', latestCapturedAt: null };
  }
}

export async function triggerServerEiaCapture(
  fetchImpl: typeof fetch = fetch,
  baseUrl = '',
): Promise<{ vintage: VintageSnapshot; captured: boolean } | null> {
  try {
    const prefix = baseUrl.replace(/\/$/, '');
    const resp = await fetchImpl(`${prefix}/api/vintages/eia-natgas/capture`, {
      method: 'POST',
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      captured?: boolean;
      vintage?: VintageSnapshot;
    };
    if (
      !data.vintage ||
      data.vintage.isPointInTime !== true ||
      data.vintage.kind === 'latest-revised-baseline'
    ) {
      return null;
    }
    return { vintage: data.vintage, captured: Boolean(data.captured) };
  } catch {
    return null;
  }
}

interface RawHistoryFile {
  fetchedAt?: string;
  releaseLabel?: string;
  sourceUrl?: string;
  sourceArtifactHash?: string;
  rows?: Array<{ eventTime?: string; value?: string }>;
}

export async function loadEiaContextSpine(
  fetchImpl: typeof fetch = fetch,
): Promise<VintageSnapshot | null> {
  try {
    const response = await fetchImpl('/room-data/eia-storage-history.json', {
      cache: 'force-cache',
    });
    if (!response.ok) return null;
    const raw = (await response.json()) as RawHistoryFile;
    if (!Array.isArray(raw.rows) || raw.rows.length === 0) return null;

    const observations: VintageObservation[] = [];
    for (const row of raw.rows) {
      if (typeof row.eventTime !== 'string' || typeof row.value !== 'string') continue;
      const numeric = Number(row.value);
      if (!Number.isFinite(numeric)) continue;
      observations.push({
        weekEnding: row.eventTime.slice(0, 10),
        value: numeric,
      });
    }
    observations.sort((a, b) => a.weekEnding.localeCompare(b.weekEnding));

    return {
      id: 'eia-context-spine',
      seriesId: 'eia-natgas',
      releaseDate: '2026-09-03',
      releaseInstant: raw.fetchedAt ?? '2026-09-05T15:19:47.816Z',
      label: raw.releaseLabel ?? 'EIA 585-week history (revised baseline)',
      kind: 'latest-revised-baseline',
      origin: 'context-spine',
      isPointInTime: false,
      sourceUrl: raw.sourceUrl ?? 'https://ir.eia.gov/ngs/ngshistory.xls',
      sourceArtifactHash: raw.sourceArtifactHash ?? null,
      provenanceNote:
        '585-week latest revised history for seasonal context only — never used as "as known then".',
      observations,
    };
  } catch {
    return null;
  }
}

export function loadSavedVintages(): VintageSnapshot[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const text = localStorage.getItem(VINTAGES_STORAGE_KEY);
    if (!text) return [];
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VintageSnapshot =>
        typeof item === 'object' &&
        item !== null &&
        item.isPointInTime === true &&
        item.kind !== 'latest-revised-baseline' &&
        Array.isArray(item.observations),
    );
  } catch {
    return [];
  }
}

export function saveCustomVintage(vintage: VintageSnapshot): void {
  if (!vintage.isPointInTime || vintage.kind === 'latest-revised-baseline') {
    return;
  }
  try {
    if (typeof localStorage === 'undefined') return;
    const current = loadSavedVintages().filter((entry) => entry.id !== vintage.id);
    current.push(vintage);
    current.sort((a, b) => a.releaseInstant.localeCompare(b.releaseInstant));
    localStorage.setItem(VINTAGES_STORAGE_KEY, JSON.stringify(current.slice(-24)));
  } catch {
    // Ignore storage quota issues so UI remains functional
  }
}
