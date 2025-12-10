/**
 * PeerList - Sortable, filterable table of network peers
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import type { NetworkStats } from '../hooks/useNetworkStats';
import type { PeerInfo, PeerConnectionState } from '../../network/types';

// =============================================================================
// Types
// =============================================================================

interface Props {
  stats: NetworkStats | null;
  onSelectPeer: (peer: PeerInfo) => void;
  refreshKey: number;
}

type SortField = 'id' | 'state' | 'reputation' | 'transferCount' | 'lastSeen' | 'rtt';
type SortDirection = 'asc' | 'desc';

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
  table: {
    width: '100%',
    borderCollapse: 'collapse' as const,
    fontSize: '13px',
  },
  th: {
    textAlign: 'left' as const,
    padding: '12px 8px',
    borderBottom: '1px solid #333',
    color: '#888',
    fontWeight: 500,
    cursor: 'pointer',
    userSelect: 'none' as const,
  },
  thActive: {
    color: '#daf902',
  },
  td: {
    padding: '12px 8px',
    borderBottom: '1px solid #222',
    color: '#ccc',
  },
  row: {
    cursor: 'pointer',
    transition: 'background 0.2s',
  },
  rowHover: {
    background: '#1a1a1a',
  },
  peerId: {
    fontFamily: 'monospace',
    color: '#00eeee',
  },
  stateConnected: {
    color: '#7fff7f',
  },
  stateConnecting: {
    color: '#daf902',
  },
  stateDisconnected: {
    color: '#666',
  },
  stateFailed: {
    color: '#ff4444',
  },
  reputation: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  reputationBar: {
    width: '60px',
    height: '6px',
    background: '#333',
    borderRadius: '3px',
    overflow: 'hidden',
  },
  reputationFill: {
    height: '100%',
    borderRadius: '3px',
    transition: 'width 0.3s',
  },
  empty: {
    textAlign: 'center' as const,
    color: '#666',
    padding: '40px 20px',
  },
  relayBadge: {
    display: 'inline-block',
    padding: '2px 6px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '3px',
    fontSize: '10px',
    color: '#888',
    marginLeft: '8px',
  },
};

// =============================================================================
// Helpers
// =============================================================================

function truncatePeerId(peerId: string): string {
  if (peerId.length <= 16) return peerId;
  return `${peerId.slice(0, 8)}...${peerId.slice(-6)}`;
}

function getStateStyle(state: PeerConnectionState) {
  switch (state) {
    case 'connected':
      return styles.stateConnected;
    case 'connecting':
      return styles.stateConnecting;
    case 'failed':
      return styles.stateFailed;
    default:
      return styles.stateDisconnected;
  }
}

function getReputationColor(reputation: number): string {
  if (reputation >= 80) return '#7fff7f';
  if (reputation >= 50) return '#daf902';
  if (reputation >= 20) return '#ffcc00';
  return '#ff4444';
}

function formatLastSeen(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

// =============================================================================
// Component
// =============================================================================

export function PeerList({ stats, onSelectPeer, refreshKey }: Props) {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<PeerConnectionState | 'all'>('all');
  const [sortField, setSortField] = useState<SortField>('reputation');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [hoveredRow, setHoveredRow] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);

  // Fetch peers from global network
  useEffect(() => {
    const fetchPeers = () => {
      const network = window.__D4DA_NETWORK__;
      if (network?.getPeers) {
        const peerList = network.getPeers();
        setPeers(peerList as PeerInfo[]);
      }
    };

    fetchPeers();
    const interval = setInterval(fetchPeers, 2000);
    return () => clearInterval(interval);
  }, [refreshKey]);

  const filteredPeers = useMemo(() => {
    let result = [...peers];

    // Apply search filter
    if (search) {
      const searchLower = search.toLowerCase();
      result = result.filter(
        (p) =>
          p.id.toLowerCase().includes(searchLower) ||
          p.address.toLowerCase().includes(searchLower)
      );
    }

    // Apply state filter
    if (stateFilter !== 'all') {
      result = result.filter((p) => p.state === stateFilter);
    }

    // Apply sort
    result.sort((a, b) => {
      let aVal: number | string;
      let bVal: number | string;

      switch (sortField) {
        case 'id':
          aVal = a.id;
          bVal = b.id;
          break;
        case 'state':
          aVal = a.state;
          bVal = b.state;
          break;
        case 'reputation':
          aVal = a.reputation;
          bVal = b.reputation;
          break;
        case 'transferCount':
          aVal = a.transferCount;
          bVal = b.transferCount;
          break;
        case 'lastSeen':
          aVal = a.lastSeen;
          bVal = b.lastSeen;
          break;
        case 'rtt':
          aVal = a.rtt ?? Infinity;
          bVal = b.rtt ?? Infinity;
          break;
        default:
          return 0;
      }

      if (typeof aVal === 'string') {
        return sortDirection === 'asc'
          ? aVal.localeCompare(bVal as string)
          : (bVal as string).localeCompare(aVal);
      }

      return sortDirection === 'asc' ? aVal - (bVal as number) : (bVal as number) - aVal;
    });

    return result;
  }, [peers, search, stateFilter, sortField, sortDirection]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) return null;
    return sortDirection === 'asc' ? ' ↑' : ' ↓';
  };

  if (peers.length === 0) {
    return (
      <div style={styles.container}>
        <div style={styles.empty}>
          <p>No peers discovered yet</p>
          <p style={{ marginTop: '8px', fontSize: '12px' }}>
            Peers will appear here once the network connects
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Controls */}
      <div style={styles.controls}>
        <input
          type="text"
          placeholder="Search by peer ID or address..."
          style={styles.search}
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
        />
        <select
          style={styles.filter}
          value={stateFilter}
          onChange={(e) =>
            setStateFilter((e.target as HTMLSelectElement).value as PeerConnectionState | 'all')
          }
        >
          <option value="all">All States</option>
          <option value="connected">Connected</option>
          <option value="connecting">Connecting</option>
          <option value="disconnected">Disconnected</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <table style={styles.table}>
        <thead>
          <tr>
            <th
              style={{ ...styles.th, ...(sortField === 'id' ? styles.thActive : {}) }}
              onClick={() => handleSort('id')}
            >
              Peer ID{renderSortIndicator('id')}
            </th>
            <th
              style={{ ...styles.th, ...(sortField === 'state' ? styles.thActive : {}) }}
              onClick={() => handleSort('state')}
            >
              State{renderSortIndicator('state')}
            </th>
            <th
              style={{ ...styles.th, ...(sortField === 'reputation' ? styles.thActive : {}) }}
              onClick={() => handleSort('reputation')}
            >
              Reputation{renderSortIndicator('reputation')}
            </th>
            <th
              style={{ ...styles.th, ...(sortField === 'transferCount' ? styles.thActive : {}) }}
              onClick={() => handleSort('transferCount')}
            >
              Transfers{renderSortIndicator('transferCount')}
            </th>
            <th
              style={{ ...styles.th, ...(sortField === 'lastSeen' ? styles.thActive : {}) }}
              onClick={() => handleSort('lastSeen')}
            >
              Last Seen{renderSortIndicator('lastSeen')}
            </th>
            <th
              style={{ ...styles.th, ...(sortField === 'rtt' ? styles.thActive : {}) }}
              onClick={() => handleSort('rtt')}
            >
              RTT{renderSortIndicator('rtt')}
            </th>
          </tr>
        </thead>
        <tbody>
          {filteredPeers.map((peer) => (
            <tr
              key={peer.id}
              style={{
                ...styles.row,
                ...(hoveredRow === peer.id ? styles.rowHover : {}),
              }}
              onClick={() => onSelectPeer(peer)}
              onMouseEnter={() => setHoveredRow(peer.id)}
              onMouseLeave={() => setHoveredRow(null)}
            >
              <td style={{ ...styles.td, ...styles.peerId }}>{truncatePeerId(peer.id)}</td>
              <td style={{ ...styles.td, ...getStateStyle(peer.state) }}>{peer.state}</td>
              <td style={styles.td}>
                <div style={styles.reputation}>
                  <div style={styles.reputationBar}>
                    <div
                      style={{
                        ...styles.reputationFill,
                        width: `${peer.reputation}%`,
                        background: getReputationColor(peer.reputation),
                      }}
                    />
                  </div>
                  <span>{peer.reputation}</span>
                </div>
              </td>
              <td style={styles.td}>{peer.transferCount}</td>
              <td style={styles.td}>{formatLastSeen(peer.lastSeen)}</td>
              <td style={styles.td}>{peer.rtt ? `${peer.rtt}ms` : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {filteredPeers.length === 0 && peers.length > 0 && (
        <div style={{ ...styles.empty, padding: '20px' }}>No peers match your filters</div>
      )}
    </div>
  );
}
