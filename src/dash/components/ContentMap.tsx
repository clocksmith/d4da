/**
 * ContentMap - Shows what content is available and where
 *
 * Queries DHT for content providers and local content store for cached data.
 * Shows content distribution across the network.
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import { getDatabaseService } from '../../lib/db-singleton';
import { getNetworkDHT } from '../../network';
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
      try {
        const db = getDatabaseService();
        await db.init();

        // Get content stats from DuckDB
        const contentStats = await db.getContentStats();

        // Get DHT instance for provider info
        const dht = getNetworkDHT();

        // List all indexed content hashes
        const hashes = await db.listContentHashes();

        const contentRecords: ContentRecord[] = [];

        for (const hash of hashes) {
          // Get index record for this hash
          const indexRecord = await db.getContentIndex(hash);

          // Get providers from DHT if available
          let providers: string[] = [];
          let providerCount = 0;

          if (dht) {
            // Check if this content has providers
            const findResult = await dht.findProviders(hash as any);
            if (findResult.ok) {
              providers = findResult.value; // Array of PeerId strings
              providerCount = providers.length;
            }
          }

          contentRecords.push({
            hash,
            feedId: indexRecord?.feedId,
            sizeBytes: indexRecord?.sizeBytes ?? 0,
            providerCount: Math.max(providerCount, 1), // At least local
            providers: providers.length > 0 ? providers : ['local'],
            lastAnnounced: indexRecord?.lastAccessed ?? Date.now(),
            timesServed: indexRecord?.accessCount ?? 0,
            isLocal: true, // If it's in our index, it's local
          });
        }

        setContent(contentRecords);
      } catch (err) {
        console.warn('[ContentMap] Failed to fetch content:', err);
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
      <div>
        <div className="d4-empty">
          <p className="d4-empty__title">No content discovered yet</p>
          <p className="d4-empty__description">
            Content will appear here as data is announced to the DHT
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Stats Summary */}
      <div className="d4-flex d4-gap-8" style={{ marginBottom: 'var(--d4-space-8)', padding: 'var(--d4-space-6) var(--d4-space-8)', background: 'var(--d4-bg-elevated)', borderRadius: 'var(--d4-radius-xl)' }}>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Total Content:</span>
          <span className="d4-mono">{totalStats.totalContent}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Local:</span>
          <span className="d4-mono d4-text-success">{totalStats.localContent}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Total Size:</span>
          <span className="d4-mono">{formatBytes(totalStats.totalBytes)}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Providers:</span>
          <span className="d4-mono">{totalStats.totalProviders}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="d4-table-controls">
        <input
          type="text"
          placeholder="Search by hash or feed ID..."
          className="d4-input"
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
        />
        <label className="d4-flex d4-items-center d4-gap-4 d4-text-muted">
          <input
            type="checkbox"
            className="d4-checkbox"
            checked={showLocalOnly}
            onChange={(e) => setShowLocalOnly((e.target as HTMLInputElement).checked)}
          />
          Local only
        </label>
      </div>

      {/* Content Grid */}
      <div className="d4-content-grid">
        {filteredContent.map((item) => (
          <div key={item.hash} className="d4-card d4-card--elevated">
            <div className="d4-flex d4-justify-between d4-items-center" style={{ marginBottom: 'var(--d4-space-6)' }}>
              <span className="d4-text-cyan d4-mono" style={{ fontSize: 'var(--d4-text-md)' }}>{truncateHash(item.hash)}</span>
              {item.isLocal && <span className="d4-badge d4-badge--success">LOCAL</span>}
            </div>

            {item.feedId && (
              <div className="d4-info-row">
                <span className="d4-info-row__label">Feed</span>
                <span className="d4-info-row__value">{item.feedId}</span>
              </div>
            )}

            <div className="d4-info-row">
              <span className="d4-info-row__label">Size</span>
              <span className="d4-info-row__value">{formatBytes(item.sizeBytes)}</span>
            </div>

            <div className="d4-info-row">
              <span className="d4-info-row__label">Last Announced</span>
              <span className="d4-info-row__value">{formatTime(item.lastAnnounced)}</span>
            </div>

            <div className="d4-info-row">
              <span className="d4-info-row__label">Times Served</span>
              <span className="d4-info-row__value">{item.timesServed}</span>
            </div>

            <div style={{ marginTop: 'var(--d4-space-6)', paddingTop: 'var(--d4-space-6)', borderTop: '1px solid var(--d4-border-default)' }}>
              <div className="d4-info-row__label" style={{ marginBottom: 'var(--d4-space-4)' }}>
                Providers ({item.providerCount})
              </div>
              <div className="d4-flex" style={{ flexWrap: 'wrap', gap: 'var(--d4-space-2)' }}>
                {item.providers.slice(0, 5).map((p) => (
                  <span key={p} className="d4-chip d4-text-lime">
                    {truncateHash(p)}
                  </span>
                ))}
                {item.providers.length > 5 && (
                  <span className="d4-chip">
                    +{item.providers.length - 5} more
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {filteredContent.length === 0 && content.length > 0 && (
        <div className="d4-empty">No content matches your filters</div>
      )}
    </div>
  );
}
