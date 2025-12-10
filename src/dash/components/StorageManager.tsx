/**
 * StorageManager - Manage historical stats storage
 *
 * Allows users to view storage usage, export data, and prune old stats.
 */

import { useState, useEffect, useCallback } from 'preact/hooks';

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
  total: {
    sizeBytes: number;
  };
}

// =============================================================================
// Helpers
// =============================================================================

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function formatDate(timestamp: number): string {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleDateString();
}

function formatNumber(n: number): string {
  return n.toLocaleString();
}

// =============================================================================
// Component
// =============================================================================

export function StorageManager({ refreshKey }: Props) {
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [retentionDays, setRetentionDays] = useState(30);
  const [isExporting, setIsExporting] = useState(false);
  const [isPruning, setIsPruning] = useState(false);

  // Fetch storage info
  useEffect(() => {
    const fetchStorageInfo = async () => {
      setIsLoading(true);
      try {
        // TODO: Query DuckDB for actual storage stats
        // For now, show empty/zero state
        setStorage({
          networkStats: {
            count: 0,
            sizeBytes: 0,
            oldestTimestamp: 0,
            newestTimestamp: 0,
          },
          peerHistory: {
            count: 0,
            sizeBytes: 0,
            uniquePeers: 0,
          },
          transferLog: {
            count: 0,
            sizeBytes: 0,
          },
          total: {
            sizeBytes: 0,
          },
        });
      } catch (error) {
        console.error('Failed to fetch storage info:', error);
      }
      setIsLoading(false);
    };

    fetchStorageInfo();
  }, [refreshKey]);

  const handleExportAll = useCallback(async () => {
    setIsExporting(true);
    try {
      // TODO: Export all stats data from DuckDB
      const exportData = {
        exportedAt: new Date().toISOString(),
        networkStats: [],
        peerHistory: [],
        transferLog: [],
      };

      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `d4da-stats-export-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Export failed:', error);
      alert('Export failed: ' + (error as Error).message);
    }
    setIsExporting(false);
  }, []);

  const handlePruneOld = useCallback(async () => {
    if (!confirm(`Delete all stats older than ${retentionDays} days? This cannot be undone.`)) {
      return;
    }

    setIsPruning(true);
    try {
      // TODO: Delete old records from DuckDB
      const cutoffTimestamp = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
      console.log(`Pruning stats older than ${new Date(cutoffTimestamp).toISOString()}`);
      alert('Pruning not yet implemented');
    } catch (error) {
      console.error('Prune failed:', error);
      alert('Prune failed: ' + (error as Error).message);
    }
    setIsPruning(false);
  }, [retentionDays]);

  const handleClearAll = useCallback(async () => {
    if (!confirm('Delete ALL historical stats? This cannot be undone.')) {
      return;
    }
    if (!confirm('Are you absolutely sure? All stats data will be permanently deleted.')) {
      return;
    }

    try {
      // TODO: Clear all stats tables in DuckDB
      console.log('Clearing all stats...');
      alert('Clear all not yet implemented');
    } catch (error) {
      console.error('Clear failed:', error);
      alert('Clear failed: ' + (error as Error).message);
    }
  }, []);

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
      {/* Header */}
      <div className="d4-flex d4-justify-between d4-items-center" style={{ marginBottom: 'var(--d4-space-12)' }}>
        <span style={{ fontSize: 'var(--d4-text-xl)', fontWeight: 600 }}>Stats Storage Management</span>
        <div className="d4-flex d4-gap-4">
          <button
            className="d4-btn"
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
              value={retentionDays}
              onChange={(e) => setRetentionDays(parseInt((e.target as HTMLInputElement).value) || 30)}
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
            Stats older than the retention period will be deleted. Consider exporting before pruning.
          </p>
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
            Permanently delete all historical stats data. This action cannot be undone.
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
