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
// Styles
// =============================================================================

const styles = {
  container: {
    width: '100%',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '24px',
  },
  title: {
    fontSize: '16px',
    fontWeight: 600,
    color: '#ccc',
  },
  actions: {
    display: 'flex',
    gap: '8px',
  },
  button: {
    padding: '8px 16px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    cursor: 'pointer',
    fontSize: '13px',
    transition: 'all 0.2s',
  },
  buttonPrimary: {
    background: '#daf902',
    color: '#000',
    border: '1px solid #daf902',
    fontWeight: 600,
  },
  buttonDanger: {
    background: '#ff444422',
    color: '#ff4444',
    border: '1px solid #ff4444',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
    gap: '16px',
    marginBottom: '24px',
  },
  card: {
    background: '#1a1a1a',
    border: '1px solid #222',
    borderRadius: '8px',
    padding: '20px',
  },
  cardTitle: {
    fontSize: '14px',
    fontWeight: 600,
    color: '#daf902',
    marginBottom: '16px',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  cardIcon: {
    width: '20px',
    height: '20px',
    opacity: 0.8,
  },
  stat: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '8px 0',
    borderBottom: '1px solid #2a2a2a',
  },
  statLast: {
    borderBottom: 'none',
  },
  statLabel: {
    color: '#888',
    fontSize: '13px',
  },
  statValue: {
    color: '#ccc',
    fontSize: '13px',
    fontFamily: 'monospace',
  },
  totalCard: {
    background: 'linear-gradient(135deg, #1a1a1a 0%, #252525 100%)',
    border: '1px solid #333',
  },
  totalValue: {
    fontSize: '32px',
    fontWeight: 600,
    color: '#daf902',
    textAlign: 'center' as const,
    marginBottom: '8px',
  },
  totalLabel: {
    fontSize: '12px',
    color: '#888',
    textAlign: 'center' as const,
  },
  progressBar: {
    width: '100%',
    height: '8px',
    background: '#333',
    borderRadius: '4px',
    overflow: 'hidden',
    marginTop: '16px',
  },
  progressFill: {
    height: '100%',
    borderRadius: '4px',
    transition: 'width 0.3s',
  },
  section: {
    marginBottom: '24px',
  },
  sectionTitle: {
    fontSize: '14px',
    fontWeight: 600,
    color: '#888',
    marginBottom: '12px',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
  },
  dangerZone: {
    background: '#ff444411',
    border: '1px solid #ff444433',
    borderRadius: '8px',
    padding: '20px',
  },
  dangerTitle: {
    color: '#ff4444',
    fontSize: '14px',
    fontWeight: 600,
    marginBottom: '8px',
  },
  dangerDescription: {
    color: '#888',
    fontSize: '12px',
    marginBottom: '16px',
  },
  retentionControls: {
    display: 'flex',
    gap: '12px',
    alignItems: 'center',
    marginBottom: '16px',
  },
  input: {
    width: '80px',
    padding: '8px 12px',
    background: '#0f0f0f',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    fontSize: '13px',
  },
  select: {
    padding: '8px 12px',
    background: '#0f0f0f',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    fontSize: '13px',
    cursor: 'pointer',
  },
  empty: {
    textAlign: 'center' as const,
    color: '#666',
    padding: '40px 20px',
  },
};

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
      <div style={styles.container}>
        <div style={styles.empty}>Loading storage information...</div>
      </div>
    );
  }

  if (!storage) {
    return (
      <div style={styles.container}>
        <div style={styles.empty}>Failed to load storage information</div>
      </div>
    );
  }

  // Calculate storage breakdown for visualization
  const maxSize = 500 * 1024 * 1024; // 500MB reference
  const usagePercent = Math.min((storage.total.sizeBytes / maxSize) * 100, 100);

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <span style={styles.title}>Stats Storage Management</span>
        <div style={styles.actions}>
          <button
            style={styles.button}
            onClick={handleExportAll}
            disabled={isExporting}
          >
            {isExporting ? 'Exporting...' : 'Export All'}
          </button>
        </div>
      </div>

      {/* Storage Cards */}
      <div style={styles.grid}>
        {/* Total Storage */}
        <div style={{ ...styles.card, ...styles.totalCard }}>
          <div style={styles.totalValue}>{formatBytes(storage.total.sizeBytes)}</div>
          <div style={styles.totalLabel}>Total Stats Storage</div>
          <div style={styles.progressBar}>
            <div
              style={{
                ...styles.progressFill,
                width: `${usagePercent}%`,
                background:
                  usagePercent > 80
                    ? '#ff4444'
                    : usagePercent > 50
                    ? '#ffcc00'
                    : '#7fff7f',
              }}
            />
          </div>
          <div style={{ ...styles.totalLabel, marginTop: '8px' }}>
            {usagePercent.toFixed(1)}% of 500MB reference
          </div>
        </div>

        {/* Network Stats */}
        <div style={styles.card}>
          <div style={styles.cardTitle}>Network Stats</div>
          <div style={styles.stat}>
            <span style={styles.statLabel}>Records</span>
            <span style={styles.statValue}>{formatNumber(storage.networkStats.count)}</span>
          </div>
          <div style={styles.stat}>
            <span style={styles.statLabel}>Size</span>
            <span style={styles.statValue}>{formatBytes(storage.networkStats.sizeBytes)}</span>
          </div>
          <div style={styles.stat}>
            <span style={styles.statLabel}>Oldest</span>
            <span style={styles.statValue}>{formatDate(storage.networkStats.oldestTimestamp)}</span>
          </div>
          <div style={{ ...styles.stat, ...styles.statLast }}>
            <span style={styles.statLabel}>Newest</span>
            <span style={styles.statValue}>{formatDate(storage.networkStats.newestTimestamp)}</span>
          </div>
        </div>

        {/* Peer History */}
        <div style={styles.card}>
          <div style={styles.cardTitle}>Peer History</div>
          <div style={styles.stat}>
            <span style={styles.statLabel}>Records</span>
            <span style={styles.statValue}>{formatNumber(storage.peerHistory.count)}</span>
          </div>
          <div style={styles.stat}>
            <span style={styles.statLabel}>Size</span>
            <span style={styles.statValue}>{formatBytes(storage.peerHistory.sizeBytes)}</span>
          </div>
          <div style={{ ...styles.stat, ...styles.statLast }}>
            <span style={styles.statLabel}>Unique Peers</span>
            <span style={styles.statValue}>{formatNumber(storage.peerHistory.uniquePeers)}</span>
          </div>
        </div>

        {/* Transfer Log */}
        <div style={styles.card}>
          <div style={styles.cardTitle}>Transfer Log</div>
          <div style={styles.stat}>
            <span style={styles.statLabel}>Records</span>
            <span style={styles.statValue}>{formatNumber(storage.transferLog.count)}</span>
          </div>
          <div style={{ ...styles.stat, ...styles.statLast }}>
            <span style={styles.statLabel}>Size</span>
            <span style={styles.statValue}>{formatBytes(storage.transferLog.sizeBytes)}</span>
          </div>
        </div>
      </div>

      {/* Retention Settings */}
      <div style={styles.section}>
        <div style={styles.sectionTitle}>Data Retention</div>
        <div style={styles.card}>
          <div style={styles.retentionControls}>
            <span style={{ color: '#888' }}>Keep stats for the last</span>
            <input
              type="number"
              min="1"
              max="365"
              value={retentionDays}
              onChange={(e) => setRetentionDays(parseInt((e.target as HTMLInputElement).value) || 30)}
              style={styles.input}
            />
            <span style={{ color: '#888' }}>days</span>
            <button
              style={styles.button}
              onClick={handlePruneOld}
              disabled={isPruning}
            >
              {isPruning ? 'Pruning...' : 'Prune Old Data'}
            </button>
          </div>
          <p style={{ color: '#666', fontSize: '12px' }}>
            Stats older than the retention period will be deleted. Consider exporting before pruning.
          </p>
        </div>
      </div>

      {/* Danger Zone */}
      <div style={styles.section}>
        <div style={styles.sectionTitle}>Danger Zone</div>
        <div style={styles.dangerZone}>
          <div style={styles.dangerTitle}>Clear All Stats</div>
          <div style={styles.dangerDescription}>
            Permanently delete all historical stats data. This action cannot be undone.
            Consider exporting your data first if you want to preserve it.
          </div>
          <button style={{ ...styles.button, ...styles.buttonDanger }} onClick={handleClearAll}>
            Delete All Stats
          </button>
        </div>
      </div>
    </div>
  );
}
