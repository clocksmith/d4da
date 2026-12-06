/**
 * Storage tab rules with no DOM: what is stored, and what a retention period means.
 */

export interface StorageInfo {
  networkStats: { count: number; sizeBytes: number; oldestTimestamp: number; newestTimestamp: number };
  peerHistory: { count: number; sizeBytes: number; uniquePeers: number };
  transferLog: { count: number; sizeBytes: number };
  receipts: { total: number; settled: number; unsettled: number; totalSizeBytes: number };
  total: { sizeBytes: number };
}

export interface ReceiptStats {
  total: number;
  settled: number;
  unsettled: number;
  totalSizeBytes: number;
}

export interface StatsCounts {
  networkStats: number;
  peerHistory: number;
  transferLog: number;
}

export const RETENTION_MIN_DAYS = 1;
export const RETENTION_MAX_DAYS = 365;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** The usage bar is drawn against this size; it is a reference, not a limit. */
export const REFERENCE_BYTES = 500 * 1024 * 1024;

/**
 * The retention period exactly as typed: a whole number of days from 1 to 365, or null.
 * Nothing is clamped or defaulted, because the result decides what gets deleted. "7.5", "500",
 * "" and "1e2" are all null.
 */
export function readRetentionDays(text: string): number | null {
  if (!/^[0-9]+$/.test(text.trim())) return null;
  const days = Number(text.trim());
  return days >= RETENTION_MIN_DAYS && days <= RETENTION_MAX_DAYS ? days : null;
}

/** Records with a timestamp before this are deleted by a prune of `days`. */
export function retentionCutoff(now: number, days: number): number {
  return now - days * DAY_MS;
}

// Rough sizes per record; the database does not report bytes per table.
const NETWORK_STATS_BYTES = 200;
const PEER_HISTORY_BYTES = 150;
const TRANSFER_LOG_BYTES = 250;

export function summarizeStorage(receipts: ReceiptStats, counts: StatsCounts, now: number): StorageInfo {
  const networkStatsSize = counts.networkStats * NETWORK_STATS_BYTES;
  const peerHistorySize = counts.peerHistory * PEER_HISTORY_BYTES;
  const transferLogSize = counts.transferLog * TRANSFER_LOG_BYTES;
  return {
    networkStats: { count: counts.networkStats, sizeBytes: networkStatsSize, oldestTimestamp: 0, newestTimestamp: now },
    peerHistory: { count: counts.peerHistory, sizeBytes: peerHistorySize, uniquePeers: 0 },
    transferLog: { count: counts.transferLog, sizeBytes: transferLogSize },
    receipts,
    total: { sizeBytes: networkStatsSize + peerHistorySize + transferLogSize + receipts.totalSizeBytes },
  };
}

export const EMPTY_STORAGE: StorageInfo = summarizeStorage(
  { total: 0, settled: 0, unsettled: 0, totalSizeBytes: 0 },
  { networkStats: 0, peerHistory: 0, transferLog: 0 },
  0,
);

export function usagePercent(info: StorageInfo): number {
  return Math.min((info.total.sizeBytes / REFERENCE_BYTES) * 100, 100);
}
