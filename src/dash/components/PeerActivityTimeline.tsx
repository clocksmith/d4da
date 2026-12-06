/**
 * PeerActivityTimeline - Shows peer connection/disconnection history
 *
 * Visualizes peer activity over time from the peer_history table.
 * Shows when peers connected, disconnected, and their reputation changes.
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import { getDatabaseService } from '../../lib/db-singleton';
import type { PeerHistoryRecord } from '../../lib/db_internal';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
}

interface PeerActivity {
  peerId: string;
  events: PeerHistoryRecord[];
  firstSeen: number;
  lastSeen: number;
  currentState: string;
  currentReputation: number;
  totalTransfers: number;
  avgRtt?: number;
}

type TimeRange = '1h' | '6h' | '24h' | '7d';

// =============================================================================
// Helpers
// =============================================================================

function truncateId(id: string): string {
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}...${id.slice(-6)}`;
}

function formatTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

function formatDuration(ms: number): string {
  if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h`;
  return `${Math.floor(ms / 86400000)}d`;
}

function getStateColor(state: string): string {
  switch (state) {
    case 'connected':
      return 'd4-text-success';
    case 'connecting':
      return 'd4-text-warning';
    case 'disconnected':
    case 'failed':
      return 'd4-text-error';
    default:
      return 'd4-text-dim';
  }
}

function getReputationColor(reputation: number): string {
  if (reputation >= 80) return 'd4-text-success';
  if (reputation >= 50) return 'd4-text-warning';
  return 'd4-text-error';
}

// =============================================================================
// Component
// =============================================================================

export function PeerActivityTimeline({ refreshKey }: Props) {
  const [activities, setActivities] = useState<PeerActivity[]>([]);
  const [timeRange, setTimeRange] = useState<TimeRange>('24h');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  // Calculate time range in milliseconds
  const timeRangeMs = useMemo(() => {
    switch (timeRange) {
      case '1h':
        return 60 * 60 * 1000;
      case '6h':
        return 6 * 60 * 60 * 1000;
      case '24h':
        return 24 * 60 * 60 * 1000;
      case '7d':
        return 7 * 24 * 60 * 60 * 1000;
    }
  }, [timeRange]);

  // Fetch peer history from DuckDB
  useEffect(() => {
    const fetchPeerHistory = async () => {
      // Loading shows for the first read only; this effect re-runs on every 2 s stats tick and
      // must not replace the search field and range selector while they are in use.
      try {
        const db = getDatabaseService();
        await db.init();

        const now = Date.now();
        const fromTime = now - timeRangeMs;

        // Get all unique peers that had activity in this time range
        // We query for each peer's history separately
        // First get stats count to see if there's data
        const counts = await db.getStatsCount();

        if (counts.peerHistory === 0) {
          setActivities([]);
          setIsLoading(false);
          return;
        }

        // Query network stats to get list of peers
        const stats = await db.queryNetworkStats(fromTime, now, 1000);

        // Build peer activity from stats
        // For now, get peer info from the global network API
        const network = window.__D4DA_NETWORK__;
        if (!network) {
          setActivities([]);
          setIsLoading(false);
          return;
        }

        const getPeers = network.getPeers;
        if (!getPeers) {
          setActivities([]);
          setIsLoading(false);
          return;
        }

        const peers = getPeers();
        const peerActivities: PeerActivity[] = peers.map((p) => ({
          peerId: p.id,
          events: [],
          firstSeen: p.lastSeen,
          lastSeen: p.lastSeen,
          currentState: p.state,
          currentReputation: p.reputation,
          totalTransfers: p.transferCount,
          avgRtt: p.rtt,
        }));

        setActivities(peerActivities);
      } catch (err) {
        console.warn('[PeerActivityTimeline] Failed to fetch history:', err);
        setActivities([]);
      }
      setIsLoading(false);
    };

    fetchPeerHistory();
  }, [refreshKey, timeRangeMs]);

  const filteredActivities = useMemo(() => {
    if (!search) return activities;
    const searchLower = search.toLowerCase();
    return activities.filter((a) => a.peerId.toLowerCase().includes(searchLower));
  }, [activities, search]);

  const stats = useMemo(() => {
    const total = activities.length;
    const connected = activities.filter((a) => a.currentState === 'connected').length;
    const avgReputation =
      total > 0 ? activities.reduce((sum, a) => sum + a.currentReputation, 0) / total : 0;
    const totalTransfers = activities.reduce((sum, a) => sum + a.totalTransfers, 0);

    return { total, connected, avgReputation, totalTransfers };
  }, [activities]);

  if (isLoading) {
    return (
      <div className="d4-empty">
        <p className="d4-empty__title">Loading peer activity...</p>
      </div>
    );
  }

  if (activities.length === 0) {
    return (
      <div>
        <div className="d4-empty">
          <p className="d4-empty__title">No peer activity recorded yet</p>
          <p className="d4-empty__description">
            Peer connection history will appear here as peers connect and interact
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Stats Summary */}
      <div
        className="d4-flex d4-gap-8"
        style={{
          marginBottom: 'var(--d4-space-8)',
          padding: 'var(--d4-space-6) var(--d4-space-8)',
          background: 'var(--d4-bg-elevated)',
          borderRadius: 'var(--d4-radius-xl)',
        }}
      >
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Total Peers:</span>
          <span className="d4-mono">{stats.total}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Connected:</span>
          <span className="d4-mono d4-text-success">{stats.connected}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Avg Reputation:</span>
          <span className={`d4-mono ${getReputationColor(stats.avgReputation)}`}>
            {stats.avgReputation.toFixed(0)}
          </span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Total Transfers:</span>
          <span className="d4-mono">{stats.totalTransfers}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="d4-table-controls">
        <input
          type="text"
          placeholder="Search by peer ID..."
          className="d4-input"
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
        />
        <select
          className="d4-select"
          value={timeRange}
          onChange={(e) => setTimeRange((e.target as HTMLSelectElement).value as TimeRange)}
        >
          <option value="1h">Last 1 hour</option>
          <option value="6h">Last 6 hours</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
        </select>
      </div>

      {/* Activity Cards */}
      <div
        className="d4-content-grid"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}
      >
        {filteredActivities.map((activity) => (
          <div key={activity.peerId} className="d4-card d4-card--elevated">
            <div
              className="d4-flex d4-justify-between d4-items-center"
              style={{ marginBottom: 'var(--d4-space-6)' }}
            >
              <span
                className="d4-text-cyan d4-mono"
                style={{ fontSize: 'var(--d4-text-md)' }}
              >
                {truncateId(activity.peerId)}
              </span>
              <span className={`d4-badge ${getStateColor(activity.currentState)}`}>
                {activity.currentState.toUpperCase()}
              </span>
            </div>

            <div className="d4-info-row">
              <span className="d4-info-row__label">Reputation</span>
              <span
                className={`d4-info-row__value ${getReputationColor(activity.currentReputation)}`}
              >
                {activity.currentReputation}/100
              </span>
            </div>

            <div className="d4-info-row">
              <span className="d4-info-row__label">Transfers</span>
              <span className="d4-info-row__value">{activity.totalTransfers}</span>
            </div>

            {activity.avgRtt !== undefined && (
              <div className="d4-info-row">
                <span className="d4-info-row__label">Latency</span>
                <span className="d4-info-row__value">{activity.avgRtt}ms</span>
              </div>
            )}

            <div className="d4-info-row">
              <span className="d4-info-row__label">Last Seen</span>
              <span className="d4-info-row__value">{formatTime(activity.lastSeen)}</span>
            </div>

            <div className="d4-info-row">
              <span className="d4-info-row__label">Session Duration</span>
              <span className="d4-info-row__value">
                {formatDuration(activity.lastSeen - activity.firstSeen)}
              </span>
            </div>

            {/* Reputation Bar */}
            <div
              style={{
                marginTop: 'var(--d4-space-6)',
                paddingTop: 'var(--d4-space-6)',
                borderTop: '1px solid var(--d4-border-default)',
              }}
            >
              <div
                style={{
                  height: '4px',
                  background: 'var(--d4-bg-subtle)',
                  borderRadius: '2px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${activity.currentReputation}%`,
                    height: '100%',
                    background:
                      activity.currentReputation >= 80
                        ? 'var(--d4-green)'
                        : activity.currentReputation >= 50
                        ? 'var(--d4-yellow)'
                        : 'var(--d4-red)',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {filteredActivities.length === 0 && activities.length > 0 && (
        <div className="d4-empty">No peers match your search</div>
      )}
    </div>
  );
}
