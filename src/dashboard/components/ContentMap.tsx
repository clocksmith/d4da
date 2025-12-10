/**
 * ContentMap - Shows what content is available and where
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import type { NetworkStats } from '../hooks/useNetworkStats';

// =============================================================================
// Types
// =============================================================================

interface Props {
  stats: NetworkStats | null;
  refreshKey: number;
}

interface ContentRecord {
  hash: string;
  feedId?: string;
  sizeBytes: number;
  providerCount: number;
  providers: string[];
  lastAnnounced: number;
  timesServed: number;
  isLocal: boolean;
}

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    width: '100%',
  },
  controls: {
    display: 'flex',
    gap: '12px',
    marginBottom: '16px',
    alignItems: 'center',
  },
  search: {
    flex: 1,
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    fontSize: '13px',
    outline: 'none',
  },
  filter: {
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    fontSize: '13px',
    cursor: 'pointer',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
    gap: '12px',
  },
  card: {
    background: '#1a1a1a',
    border: '1px solid #222',
    borderRadius: '8px',
    padding: '16px',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '12px',
  },
  hash: {
    fontFamily: 'monospace',
    color: '#00eeee',
    fontSize: '13px',
    wordBreak: 'break-all' as const,
  },
  localBadge: {
    display: 'inline-block',
    padding: '2px 8px',
    background: '#7fff7f22',
    border: '1px solid #7fff7f',
    borderRadius: '4px',
    color: '#7fff7f',
    fontSize: '10px',
    fontWeight: 600,
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '4px 0',
    fontSize: '12px',
  },
  label: {
    color: '#666',
  },
  value: {
    color: '#ccc',
  },
  providers: {
    marginTop: '12px',
    paddingTop: '12px',
    borderTop: '1px solid #333',
  },
  providerList: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '4px',
    marginTop: '8px',
  },
  providerChip: {
    padding: '2px 8px',
    background: '#0a0a0a',
    border: '1px solid #333',
    borderRadius: '4px',
    fontSize: '10px',
    fontFamily: 'monospace',
    color: '#daf902',
  },
  empty: {
    textAlign: 'center' as const,
    color: '#666',
    padding: '40px 20px',
  },
  stats: {
    display: 'flex',
    gap: '24px',
    marginBottom: '16px',
    padding: '12px 16px',
    background: '#1a1a1a',
    borderRadius: '8px',
    fontSize: '13px',
  },
  statItem: {
    display: 'flex',
    gap: '8px',
  },
  statLabel: {
    color: '#666',
  },
  statValue: {
    color: '#ccc',
    fontFamily: 'monospace',
  },
};

// =============================================================================
// Helpers
// =============================================================================

function truncateHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

// =============================================================================
// Component
// =============================================================================

export function ContentMap({ stats, refreshKey }: Props) {
  const [content, setContent] = useState<ContentRecord[]>([]);
  const [search, setSearch] = useState('');
  const [showLocalOnly, setShowLocalOnly] = useState(false);

  // Fetch content from DHT and local storage
  useEffect(() => {
    const fetchContent = async () => {
      // TODO: Query DHT content providers and local content store
      // For now, return empty - will be populated when DuckDB integration is complete
      const network = window.__D4DA_NETWORK__;
      if (network) {
        // Demo: empty for now
        setContent([]);
      }
    };

    fetchContent();
  }, [refreshKey]);

  const filteredContent = useMemo(() => {
    let result = [...content];

    if (search) {
      const searchLower = search.toLowerCase();
      result = result.filter(
        (c) =>
          c.hash.toLowerCase().includes(searchLower) ||
          c.feedId?.toLowerCase().includes(searchLower)
      );
    }

    if (showLocalOnly) {
      result = result.filter((c) => c.isLocal);
    }

    return result.sort((a, b) => b.lastAnnounced - a.lastAnnounced);
  }, [content, search, showLocalOnly]);

  const totalStats = useMemo(() => {
    const totalContent = content.length;
    const localContent = content.filter((c) => c.isLocal).length;
    const totalBytes = content.reduce((sum, c) => sum + c.sizeBytes, 0);
    const totalProviders = content.reduce((sum, c) => sum + c.providerCount, 0);

    return { totalContent, localContent, totalBytes, totalProviders };
  }, [content]);

  if (content.length === 0) {
    return (
      <div style={styles.container}>
        <div style={styles.empty}>
          <p>No content discovered yet</p>
          <p style={{ marginTop: '8px', fontSize: '12px' }}>
            Content will appear here as data is announced to the DHT
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Stats Summary */}
      <div style={styles.stats}>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Total Content:</span>
          <span style={styles.statValue}>{totalStats.totalContent}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Local:</span>
          <span style={{ ...styles.statValue, color: '#7fff7f' }}>{totalStats.localContent}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Total Size:</span>
          <span style={styles.statValue}>{formatBytes(totalStats.totalBytes)}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Providers:</span>
          <span style={styles.statValue}>{totalStats.totalProviders}</span>
        </div>
      </div>

      {/* Controls */}
      <div style={styles.controls}>
        <input
          type="text"
          placeholder="Search by hash or feed ID..."
          style={styles.search}
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#888' }}>
          <input
            type="checkbox"
            checked={showLocalOnly}
            onChange={(e) => setShowLocalOnly((e.target as HTMLInputElement).checked)}
          />
          Local only
        </label>
      </div>

      {/* Content Grid */}
      <div style={styles.grid}>
        {filteredContent.map((item) => (
          <div key={item.hash} style={styles.card}>
            <div style={styles.cardHeader}>
              <span style={styles.hash}>{truncateHash(item.hash)}</span>
              {item.isLocal && <span style={styles.localBadge}>LOCAL</span>}
            </div>

            {item.feedId && (
              <div style={styles.row}>
                <span style={styles.label}>Feed</span>
                <span style={styles.value}>{item.feedId}</span>
              </div>
            )}

            <div style={styles.row}>
              <span style={styles.label}>Size</span>
              <span style={styles.value}>{formatBytes(item.sizeBytes)}</span>
            </div>

            <div style={styles.row}>
              <span style={styles.label}>Last Announced</span>
              <span style={styles.value}>{formatTime(item.lastAnnounced)}</span>
            </div>

            <div style={styles.row}>
              <span style={styles.label}>Times Served</span>
              <span style={styles.value}>{item.timesServed}</span>
            </div>

            <div style={styles.providers}>
              <div style={styles.row}>
                <span style={styles.label}>Providers ({item.providerCount})</span>
              </div>
              <div style={styles.providerList}>
                {item.providers.slice(0, 5).map((p) => (
                  <span key={p} style={styles.providerChip}>
                    {truncateHash(p)}
                  </span>
                ))}
                {item.providers.length > 5 && (
                  <span style={{ ...styles.providerChip, color: '#666' }}>
                    +{item.providers.length - 5} more
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {filteredContent.length === 0 && content.length > 0 && (
        <div style={styles.empty}>No content matches your filters</div>
      )}
    </div>
  );
}
