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
// Styles - Using CSS classes from design system
// =============================================================================

// =============================================================================
// Helpers
// =============================================================================

function truncatePeerId(peerId: string): string {
  if (peerId.length <= 16) return peerId;
  return `${peerId.slice(0, 8)}...${peerId.slice(-6)}`;
}

function getStateClass(state: PeerConnectionState): string {
  switch (state) {
    case 'connected':
      return 'd4-state--connected';
    case 'connecting':
      return 'd4-state--connecting';
    case 'failed':
      return 'd4-state--failed';
    default:
      return 'd4-state--disconnected';
  }
}

function getReputationColor(reputation: number): string {
  if (reputation >= 80) return 'var(--d4-color-success)';
  if (reputation >= 50) return 'var(--d4-color-lime)';
  if (reputation >= 20) return 'var(--d4-color-warning)';
  return 'var(--d4-color-error)';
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
      <div>
        <div className="d4-empty">
          <p className="d4-empty__title">No peers discovered yet</p>
          <p className="d4-empty__description">
            Peers will appear here once the network connects
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Controls */}
      <div className="d4-table-controls">
        <input
          type="text"
          placeholder="Search by peer ID or address..."
          className="d4-input"
          value={search}
          onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
        />
        <select
          className="d4-select"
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
      <table className="d4-table">
        <thead>
          <tr>
            <th
              className={`d4-th--sortable ${sortField === 'id' ? 'd4-th--active' : ''}`}
              onClick={() => handleSort('id')}
            >
              Peer ID{renderSortIndicator('id')}
            </th>
            <th
              className={`d4-th--sortable ${sortField === 'state' ? 'd4-th--active' : ''}`}
              onClick={() => handleSort('state')}
            >
              State{renderSortIndicator('state')}
            </th>
            <th
              className={`d4-th--sortable ${sortField === 'reputation' ? 'd4-th--active' : ''}`}
              onClick={() => handleSort('reputation')}
            >
              Reputation{renderSortIndicator('reputation')}
            </th>
            <th
              className={`d4-th--sortable ${sortField === 'transferCount' ? 'd4-th--active' : ''}`}
              onClick={() => handleSort('transferCount')}
            >
              Transfers{renderSortIndicator('transferCount')}
            </th>
            <th
              className={`d4-th--sortable ${sortField === 'lastSeen' ? 'd4-th--active' : ''}`}
              onClick={() => handleSort('lastSeen')}
            >
              Last Seen{renderSortIndicator('lastSeen')}
            </th>
            <th
              className={`d4-th--sortable ${sortField === 'rtt' ? 'd4-th--active' : ''}`}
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
              className="d4-tr--interactive"
              onClick={() => onSelectPeer(peer)}
            >
              <td className="d4-td--hash">{truncatePeerId(peer.id)}</td>
              <td className={getStateClass(peer.state)}>{peer.state}</td>
              <td>
                <div className="d4-progress">
                  <div className="d4-progress__bar">
                    <div
                      className="d4-progress__fill"
                      style={{
                        width: `${peer.reputation}%`,
                        background: getReputationColor(peer.reputation),
                      }}
                    />
                  </div>
                  <span className="d4-progress__value">{peer.reputation}</span>
                </div>
              </td>
              <td>{peer.transferCount}</td>
              <td className="d4-td--muted">{formatLastSeen(peer.lastSeen)}</td>
              <td>{peer.rtt ? `${peer.rtt}ms` : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {filteredPeers.length === 0 && peers.length > 0 && (
        <div className="d4-empty" style={{ padding: 'var(--d4-space-10)' }}>No peers match your filters</div>
      )}
    </div>
  );
}
