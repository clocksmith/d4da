/**
 * StorageManager - Manage historical stats storage
 *
 * Allows users to view storage usage, export data, and prune old stats.
 * Includes actions for:
 * - Prune old data (configurable retention period)
 * - Export receipts as JSON
 * - Export storage stats as JSON
 * - Clear processed/settled receipts
 */

import { useState, useEffect, useCallback } from 'preact/hooks';
import { getPersistentReceiptStorage } from '../../network/persistent-receipts';
import { getDatabaseService } from '../../lib/db-singleton';
import { formatBytes as formatSharedBytes } from '../lib/format';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
}

interface StorageInfo {
  networkStats: {
    count: number;
    sizeBytes: number;
    oldestTimestamp: number;
    newestTimestamp: number;
  };
  peerHistory: {
    count: number;
    sizeBytes: number;
    uniquePeers: number;
  };
  transferLog: {
    count: number;
    sizeBytes: number;
  };
  receipts: {
    total: number;
    settled: number;
    unsettled: number;
    totalSizeBytes: number;
  };
  total: {
    sizeBytes: number;
  };
}

interface ActionResult {
  success: boolean;
  message: string;
}

// =============================================================================
// Helpers
// =============================================================================

const formatBytes = (bytes: number): string => formatSharedBytes(bytes, 2);

function formatDate(timestamp: number): string {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleDateString();
}

function formatNumber(n: number): string {
  return n.toLocaleString();
}

/**
 * Download data as a JSON file.
 */
function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// =============================================================================
// Component
// =============================================================================

/** Whole days between 1 and 365; anything unreadable falls back to 30. */
export function parseRetentionDays(text: string): number {
  const days = Number.parseInt(text, 10);
  if (!Number.isFinite(days)) return 30;
  return Math.min(365, Math.max(1, days));
}

export function StorageManager({ refreshKey }: Props) {
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // The field keeps what was typed; the number used for pruning is derived from it. Committing
  // only on blur let the 2 s refresh render the old number back over a half-typed one.
  const [retentionDraft, setRetentionDraft] = useState('30');
  const retentionDays = parseRetentionDays(retentionDraft);
  const [isExporting, setIsExporting] = useState(false);
  const [isPruning, setIsPruning] = useState(false);
  const [isClearingReceipts, setIsClearingReceipts] = useState(false);
  const [actionMessage, setActionMessage] = useState<ActionResult | null>(null);

  // Clear action message after 5 seconds
  useEffect(() => {
    if (actionMessage) {
      const timer = setTimeout(() => setActionMessage(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [actionMessage]);

  // Fetch storage info
  const fetchStorageInfo = useCallback(async () => {
    // No loading flag here: this runs on every 2 s stats tick, and replacing the panel with the
    // loading view each time destroyed the retention input and the action message mid-use.
    try {
      // Get receipt stats from IndexedDB
      const receiptStorage = getPersistentReceiptStorage();
      const receiptStats = await receiptStorage.getStats();

      // Try to get DuckDB stats
      let dbStats = { networkStats: 0, peerHistory: 0, transferLog: 0 };
      try {
        const db = getDatabaseService();
        dbStats = await db.getStatsCount();
      } catch {
        // DuckDB may not be initialized
      }

      // Estimate sizes (rough approximation)
      const networkStatsSize = dbStats.networkStats * 200; // ~200 bytes per record
      const peerHistorySize = dbStats.peerHistory * 150;
      const transferLogSize = dbStats.transferLog * 250;

      setStorage({
        networkStats: {
          count: dbStats.networkStats,
          sizeBytes: networkStatsSize,
          oldestTimestamp: 0, // Would need additional query
          newestTimestamp: Date.now(),
        },
        peerHistory: {
          count: dbStats.peerHistory,
          sizeBytes: peerHistorySize,
          uniquePeers: 0, // Would need additional query
        },
        transferLog: {
          count: dbStats.transferLog,
          sizeBytes: transferLogSize,
        },
        receipts: receiptStats,
        total: {
          sizeBytes: networkStatsSize + peerHistorySize + transferLogSize + receiptStats.totalSizeBytes,
        },
      });
    } catch (error) {
      console.error('Failed to fetch storage info:', error);
      // Set empty state on error
      setStorage({
        networkStats: { count: 0, sizeBytes: 0, oldestTimestamp: 0, newestTimestamp: 0 },
        peerHistory: { count: 0, sizeBytes: 0, uniquePeers: 0 },
        transferLog: { count: 0, sizeBytes: 0 },
        receipts: { total: 0, settled: 0, unsettled: 0, totalSizeBytes: 0 },
        total: { sizeBytes: 0 },
      });
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    fetchStorageInfo();
  }, [refreshKey, fetchStorageInfo]);

  // ---------------------------------------------------------------------------
  // Export Actions
  // ---------------------------------------------------------------------------

  /**
   * Export all stats data as JSON.
   */
  const handleExportAll = useCallback(async () => {
    setIsExporting(true);
    try {
      const receiptStorage = getPersistentReceiptStorage();
      const receipts = await receiptStorage.getAll();

      const exportData = {
        exportedAt: new Date().toISOString(),
        version: '1.0',
        receipts: receipts.map((r) => ({
          id: r.id,
          dataHash: r.dataHash,
          feedId: r.feedId,
          from: r.from,
          to: r.to,
          sizeBytes: r.sizeBytes,
          timestamp: r.timestamp,
          settled: r.settled,
          settlementTx: r.settlementTx,
        })),
        stats: storage,
      };

      downloadJson(exportData, `d4da-stats-export-${Date.now()}.json`);
      setActionMessage({ success: true, message: 'Stats exported successfully' });
    } catch (error) {
      console.error('Export failed:', error);
      setActionMessage({ success: false, message: `Export failed: ${(error as Error).message}` });
    }
    setIsExporting(false);
  }, [storage]);

  /**
   * Export only receipts as JSON.
   */
  const handleExportReceipts = useCallback(async () => {
    try {
      const receiptStorage = getPersistentReceiptStorage();
      const receipts = await receiptStorage.getAll();

      const exportData = {
        exportedAt: new Date().toISOString(),
        version: '1.0',
        count: receipts.length,
        receipts: receipts.map((r) => ({
          id: r.id,
          dataHash: r.dataHash,
          feedId: r.feedId,
          from: r.from,
          to: r.to,
          sizeBytes: r.sizeBytes,
          timestamp: r.timestamp,
          settled: r.settled,
          settlementTx: r.settlementTx,
          signature: r.signature,
        })),
      };

      downloadJson(exportData, `d4da-receipts-${Date.now()}.json`);
      setActionMessage({ success: true, message: `Exported ${receipts.length} receipts` });
    } catch (error) {
      console.error('Export receipts failed:', error);
      setActionMessage({ success: false, message: `Export failed: ${(error as Error).message}` });
    }
  }, []);

  /**
   * Export storage metadata/stats as JSON.
   */
  const handleExportStorageStats = useCallback(async () => {
    if (!storage) {
      setActionMessage({ success: false, message: 'No storage stats available' });
      return;
    }

    try {
      const exportData = {
        exportedAt: new Date().toISOString(),
        version: '1.0',
        storage: {
          networkStats: storage.networkStats,
          peerHistory: storage.peerHistory,
          transferLog: storage.transferLog,
          receipts: storage.receipts,
          total: storage.total,
        },
      };

      downloadJson(exportData, `d4da-storage-stats-${Date.now()}.json`);
      setActionMessage({ success: true, message: 'Storage stats exported successfully' });
    } catch (error) {
      console.error('Export storage stats failed:', error);
      setActionMessage({ success: false, message: `Export failed: ${(error as Error).message}` });
    }
  }, [storage]);

  // ---------------------------------------------------------------------------
  // Prune Actions
  // ---------------------------------------------------------------------------

  /**
   * Prune data older than retention period.
   */
  const handlePruneOld = useCallback(async () => {
    if (!confirm(`Delete all data older than ${retentionDays} days? This cannot be undone.`)) {
      return;
    }

    setIsPruning(true);
    try {
      const cutoffTimestamp = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
      let totalPruned = 0;

      // Prune receipts from IndexedDB
      const receiptStorage = getPersistentReceiptStorage();
      const prunedReceipts = await receiptStorage.deleteOlderThan(cutoffTimestamp);
      totalPruned += prunedReceipts;

      // Prune network stats from DuckDB
      try {
        const db = getDatabaseService();
        const prunedStats = await db.pruneNetworkStats(cutoffTimestamp);
        totalPruned += prunedStats;
      } catch {
        // DuckDB may not be initialized
      }

      setActionMessage({
        success: true,
        message: `Pruned ${totalPruned} records older than ${retentionDays} days`,
      });

      // Refresh storage info
      await fetchStorageInfo();
    } catch (error) {
      console.error('Prune failed:', error);
      setActionMessage({ success: false, message: `Prune failed: ${(error as Error).message}` });
    }
    setIsPruning(false);
  }, [retentionDays, fetchStorageInfo]);

  /**
   * Clear all settled/processed receipts.
   */
  const handleClearSettledReceipts = useCallback(async () => {
    if (!confirm('Delete all settled receipts? This cannot be undone.')) {
      return;
    }

    setIsClearingReceipts(true);
    try {
      const receiptStorage = getPersistentReceiptStorage();
      const cleared = await receiptStorage.clearSettled();

      setActionMessage({
        success: true,
        message: `Cleared ${cleared} settled receipts`,
      });

      // Refresh storage info
      await fetchStorageInfo();
    } catch (error) {
      console.error('Clear settled receipts failed:', error);
      setActionMessage({ success: false, message: `Clear failed: ${(error as Error).message}` });
    }
    setIsClearingReceipts(false);
  }, [fetchStorageInfo]);

  /**
   * Clear all stats data (danger zone).
   */
  const handleClearAll = useCallback(async () => {
    if (!confirm('Delete ALL historical stats? This cannot be undone.')) {
      return;
    }
    if (!confirm('Are you absolutely sure? All stats data will be permanently deleted.')) {
      return;
    }

    try {
      // Clear all receipts
      const receiptStorage = getPersistentReceiptStorage();
      await receiptStorage.clear();

      // Clear DuckDB stats (prune everything)
      try {
        const db = getDatabaseService();
        await db.pruneNetworkStats(Date.now()); // Prune everything
      } catch {
        // DuckDB may not be initialized
      }

      setActionMessage({ success: true, message: 'All stats data cleared' });

      // Refresh storage info
      await fetchStorageInfo();
    } catch (error) {
      console.error('Clear failed:', error);
      setActionMessage({ success: false, message: `Clear failed: ${(error as Error).message}` });
    }
  }, [fetchStorageInfo]);

  if (isLoading) {
    return (
      <div>
        <div className="d4-empty">Loading storage information...</div>
      </div>
    );
  }

  if (!storage) {
    return (
      <div>
        <div className="d4-empty">Failed to load storage information</div>
      </div>
    );
  }

  // Calculate storage breakdown for visualization
  const maxSize = 500 * 1024 * 1024; // 500MB reference
  const usagePercent = Math.min((storage.total.sizeBytes / maxSize) * 100, 100);

  const getUsageColor = () => {
    if (usagePercent > 80) return 'var(--d4-color-error)';
    if (usagePercent > 50) return 'var(--d4-color-warning)';
    return 'var(--d4-color-success)';
  };

  return (
    <div>
      {/* Action Message Toast */}
      {actionMessage && (
        <div
          className={`d4-card ${actionMessage.success ? '' : 'd4-text-error'}`}
          style={{
            position: 'fixed',
            top: 'var(--d4-space-8)',
            right: 'var(--d4-space-8)',
            zIndex: 1000,
            background: actionMessage.success ? 'var(--d4-color-success-bg)' : 'var(--d4-color-error-bg)',
            borderColor: actionMessage.success ? 'var(--d4-color-success)' : 'var(--d4-color-error)',
            padding: 'var(--d4-space-6) var(--d4-space-8)',
            maxWidth: '400px',
          }}
        >
          <span className={actionMessage.success ? 'd4-text-success' : 'd4-text-error'}>
            {actionMessage.message}
          </span>
        </div>
      )}

      {/* Header */}
      <div className="d4-flex d4-justify-between d4-items-center" style={{ marginBottom: 'var(--d4-space-12)' }}>
        <span style={{ fontSize: 'var(--d4-text-xl)', fontWeight: 600 }}>Stats Storage Management</span>
        <div className="d4-flex d4-gap-4">
          <button
            className="d4-btn"
            onClick={handleExportStorageStats}
          >
            Export Stats
          </button>
          <button
            className="d4-btn"
            onClick={handleExportReceipts}
          >
            Export Receipts
          </button>
          <button
            className="d4-btn d4-btn--primary"
            onClick={handleExportAll}
            disabled={isExporting}
          >
            {isExporting ? 'Exporting...' : 'Export All'}
          </button>
        </div>
      </div>

      {/* Storage Cards */}
      <div className="d4-content-grid" style={{ marginBottom: 'var(--d4-space-12)' }}>
        {/* Total Storage */}
        <div className="d4-card" style={{ background: 'linear-gradient(135deg, var(--d4-bg-elevated) 0%, var(--d4-bg-hover) 100%)', borderColor: 'var(--d4-border-default)' }}>
          <div className="d4-stat-card__value" style={{ textAlign: 'center', marginBottom: 'var(--d4-space-4)' }}>
            {formatBytes(storage.total.sizeBytes)}
          </div>
          <div className="d4-text-dim" style={{ textAlign: 'center', marginBottom: 'var(--d4-space-8)' }}>
            Total Stats Storage
          </div>
          <div className="d4-progress__bar" style={{ width: '100%', height: '8px' }}>
            <div
              className="d4-progress__fill"
              style={{
                width: `${usagePercent}%`,
                background: getUsageColor(),
              }}
            />
          </div>
          <div className="d4-text-dim" style={{ textAlign: 'center', marginTop: 'var(--d4-space-4)', fontSize: 'var(--d4-text-sm)' }}>
            {usagePercent.toFixed(1)}% of 500MB reference
          </div>
        </div>

        {/* Network Stats */}
        <div className="d4-card d4-card--elevated">
          <div className="d4-card__title" style={{ marginBottom: 'var(--d4-space-8)' }}>Network Stats</div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Records</span>
            <span className="d4-info-row__value">{formatNumber(storage.networkStats.count)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Size</span>
            <span className="d4-info-row__value">{formatBytes(storage.networkStats.sizeBytes)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Oldest</span>
            <span className="d4-info-row__value">{formatDate(storage.networkStats.oldestTimestamp)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Newest</span>
            <span className="d4-info-row__value">{formatDate(storage.networkStats.newestTimestamp)}</span>
          </div>
        </div>

        {/* Peer History */}
        <div className="d4-card d4-card--elevated">
          <div className="d4-card__title" style={{ marginBottom: 'var(--d4-space-8)' }}>Peer History</div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Records</span>
            <span className="d4-info-row__value">{formatNumber(storage.peerHistory.count)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Size</span>
            <span className="d4-info-row__value">{formatBytes(storage.peerHistory.sizeBytes)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Unique Peers</span>
            <span className="d4-info-row__value">{formatNumber(storage.peerHistory.uniquePeers)}</span>
          </div>
        </div>

        {/* Transfer Log */}
        <div className="d4-card d4-card--elevated">
          <div className="d4-card__title" style={{ marginBottom: 'var(--d4-space-8)' }}>Transfer Log</div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Records</span>
            <span className="d4-info-row__value">{formatNumber(storage.transferLog.count)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Size</span>
            <span className="d4-info-row__value">{formatBytes(storage.transferLog.sizeBytes)}</span>
          </div>
        </div>

        {/* Receipts */}
        <div className="d4-card d4-card--elevated">
          <div className="d4-card__title" style={{ marginBottom: 'var(--d4-space-8)' }}>Transfer Receipts</div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Total</span>
            <span className="d4-info-row__value">{formatNumber(storage.receipts.total)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Settled</span>
            <span className="d4-info-row__value d4-text-success">{formatNumber(storage.receipts.settled)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Unsettled</span>
            <span className="d4-info-row__value d4-text-warning">{formatNumber(storage.receipts.unsettled)}</span>
          </div>
          <div className="d4-info-row">
            <span className="d4-info-row__label">Size</span>
            <span className="d4-info-row__value">{formatBytes(storage.receipts.totalSizeBytes)}</span>
          </div>
        </div>
      </div>

      {/* Retention Settings */}
      <div style={{ marginBottom: 'var(--d4-space-12)' }}>
        <div className="d4-section-title">Data Retention</div>
        <div className="d4-card d4-card--elevated">
          <div className="d4-flex d4-items-center d4-gap-6" style={{ marginBottom: 'var(--d4-space-8)' }}>
            <span className="d4-text-muted">Keep stats for the last</span>
            <input
              type="number"
              min="1"
              max="365"
              value={retentionDraft}
              onInput={(e) => setRetentionDraft((e.target as HTMLInputElement).value)}
              onBlur={() => setRetentionDraft(String(retentionDays))}
              className="d4-input"
              style={{ width: '80px' }}
            />
            <span className="d4-text-muted">days</span>
            <button
              className="d4-btn"
              onClick={handlePruneOld}
              disabled={isPruning}
            >
              {isPruning ? 'Pruning...' : 'Prune Old Data'}
            </button>
          </div>
          <p className="d4-text-dim" style={{ fontSize: 'var(--d4-text-base)' }}>
            Stats and receipts older than the retention period will be deleted. Consider exporting before pruning.
          </p>
        </div>
      </div>

      {/* Receipt Management */}
      <div style={{ marginBottom: 'var(--d4-space-12)' }}>
        <div className="d4-section-title">Receipt Management</div>
        <div className="d4-card d4-card--elevated">
          <div className="d4-flex d4-justify-between d4-items-center" style={{ marginBottom: 'var(--d4-space-8)' }}>
            <div>
              <div style={{ fontWeight: 600, marginBottom: 'var(--d4-space-2)' }}>
                Clear Settled Receipts
              </div>
              <p className="d4-text-dim" style={{ fontSize: 'var(--d4-text-base)' }}>
                Remove receipts that have been settled on Base L2. Unsettled receipts will be preserved.
              </p>
            </div>
            <button
              className="d4-btn"
              onClick={handleClearSettledReceipts}
              disabled={isClearingReceipts || storage.receipts.settled === 0}
            >
              {isClearingReceipts ? 'Clearing...' : `Clear ${storage.receipts.settled} Settled`}
            </button>
          </div>
        </div>
      </div>

      {/* Danger Zone */}
      <div>
        <div className="d4-section-title">Danger Zone</div>
        <div className="d4-card" style={{ background: 'var(--d4-color-error-bg)', borderColor: 'rgba(255, 68, 68, 0.3)' }}>
          <div className="d4-text-error" style={{ fontWeight: 600, marginBottom: 'var(--d4-space-4)' }}>
            Clear All Stats
          </div>
          <p className="d4-text-muted" style={{ fontSize: 'var(--d4-text-base)', marginBottom: 'var(--d4-space-8)' }}>
            Permanently delete all historical stats data and receipts. This action cannot be undone.
            Consider exporting your data first if you want to preserve it.
          </p>
          <button className="d4-btn d4-btn--danger" onClick={handleClearAll}>
            Delete All Stats
          </button>
        </div>
      </div>
    </div>
  );
}
