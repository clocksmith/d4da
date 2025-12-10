/**
 * TransferHistory - Timeline view of data transfers
 */

import { useState, useEffect, useMemo } from 'preact/hooks';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
}

export interface TransferRecord {
  id: string;
  timestamp: number;
  contentHash: string;
  fromPeer: string;
  toPeer: string;
  sizeBytes: number;
  durationMs: number;
  success: boolean;
  receiptId?: string;
}

type StatusFilter = 'all' | 'success' | 'failed';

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
  },
  td: {
    padding: '12px 8px',
    borderBottom: '1px solid #222',
    color: '#ccc',
  },
  hash: {
    fontFamily: 'monospace',
    color: '#00eeee',
  },
  peer: {
    fontFamily: 'monospace',
    color: '#daf902',
  },
  success: {
    color: '#7fff7f',
  },
  failed: {
    color: '#ff4444',
  },
  empty: {
    textAlign: 'center' as const,
    color: '#666',
    padding: '40px 20px',
  },
  pagination: {
    display: 'flex',
    justifyContent: 'center',
    gap: '8px',
    marginTop: '16px',
  },
  pageButton: {
    padding: '6px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    cursor: 'pointer',
    fontSize: '12px',
  },
  pageButtonActive: {
    background: '#daf902',
    color: '#000',
    border: '1px solid #daf902',
  },
  pageButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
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
  const date = new Date(timestamp);
  return date.toLocaleTimeString();
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString();
}

// =============================================================================
// Component
// =============================================================================

export function TransferHistory({ refreshKey }: Props) {
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  // Fetch transfer history from global network/DuckDB
  useEffect(() => {
    const fetchTransfers = async () => {
      // TODO: Fetch from DuckDB transfer_log table
      // For now, generate demo data if network is active
      const network = window.__D4DA_NETWORK__;
      if (network) {
        // Demo data - replace with actual DuckDB query
        const demoTransfers: TransferRecord[] = [];
        setTransfers(demoTransfers);
      }
    };

    fetchTransfers();
  }, [refreshKey]);

  const filteredTransfers = useMemo(() => {
    let result = [...transfers];

    if (search) {
      const searchLower = search.toLowerCase();
      result = result.filter(
        (t) =>
          t.contentHash.toLowerCase().includes(searchLower) ||
          t.fromPeer.toLowerCase().includes(searchLower) ||
          t.toPeer.toLowerCase().includes(searchLower)
      );
    }

    if (statusFilter !== 'all') {
      result = result.filter((t) => (statusFilter === 'success' ? t.success : !t.success));
    }

    return result.sort((a, b) => b.timestamp - a.timestamp);
  }, [transfers, search, statusFilter]);

  const paginatedTransfers = useMemo(() => {
    const start = page * pageSize;
    return filteredTransfers.slice(start, start + pageSize);
  }, [filteredTransfers, page]);

  const totalPages = Math.ceil(filteredTransfers.length / pageSize);

  const stats = useMemo(() => {
    const total = transfers.length;
    const successful = transfers.filter((t) => t.success).length;
    const failed = total - successful;
    const totalBytes = transfers.reduce((sum, t) => sum + t.sizeBytes, 0);
    const avgDuration =
      transfers.length > 0
        ? transfers.reduce((sum, t) => sum + t.durationMs, 0) / transfers.length
        : 0;

    return { total, successful, failed, totalBytes, avgDuration };
  }, [transfers]);

  if (transfers.length === 0) {
    return (
      <div style={styles.container}>
        <div style={styles.empty}>
          <p>No transfers recorded yet</p>
          <p style={{ marginTop: '8px', fontSize: '12px' }}>
            Transfer history will appear here as data is exchanged on the network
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
          <span style={styles.statLabel}>Total:</span>
          <span style={styles.statValue}>{stats.total}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Successful:</span>
          <span style={{ ...styles.statValue, color: '#7fff7f' }}>{stats.successful}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Failed:</span>
          <span style={{ ...styles.statValue, color: '#ff4444' }}>{stats.failed}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Volume:</span>
          <span style={styles.statValue}>{formatBytes(stats.totalBytes)}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Avg Duration:</span>
          <span style={styles.statValue}>{stats.avgDuration.toFixed(0)}ms</span>
        </div>
      </div>

      {/* Controls */}
      <div style={styles.controls}>
        <input
          type="text"
          placeholder="Search by hash or peer..."
          style={styles.search}
          value={search}
          onInput={(e) => {
            setSearch((e.target as HTMLInputElement).value);
            setPage(0);
          }}
        />
        <select
          style={styles.filter}
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter((e.target as HTMLSelectElement).value as StatusFilter);
            setPage(0);
          }}
        >
          <option value="all">All Status</option>
          <option value="success">Successful</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <table style={styles.table}>
        <thead>
          <tr>
            <th style={styles.th}>Time</th>
            <th style={styles.th}>Content Hash</th>
            <th style={styles.th}>From</th>
            <th style={styles.th}>To</th>
            <th style={styles.th}>Size</th>
            <th style={styles.th}>Duration</th>
            <th style={styles.th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {paginatedTransfers.map((transfer) => (
            <tr key={transfer.id}>
              <td style={styles.td}>
                <div>{formatTime(transfer.timestamp)}</div>
                <div style={{ fontSize: '11px', color: '#666' }}>
                  {formatDate(transfer.timestamp)}
                </div>
              </td>
              <td style={{ ...styles.td, ...styles.hash }}>{truncateHash(transfer.contentHash)}</td>
              <td style={{ ...styles.td, ...styles.peer }}>{truncateHash(transfer.fromPeer)}</td>
              <td style={{ ...styles.td, ...styles.peer }}>{truncateHash(transfer.toPeer)}</td>
              <td style={styles.td}>{formatBytes(transfer.sizeBytes)}</td>
              <td style={styles.td}>{transfer.durationMs}ms</td>
              <td style={{ ...styles.td, ...(transfer.success ? styles.success : styles.failed) }}>
                {transfer.success ? 'Success' : 'Failed'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={styles.pagination}>
          <button
            style={{
              ...styles.pageButton,
              ...(page === 0 ? styles.pageButtonDisabled : {}),
            }}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
          >
            Previous
          </button>
          <span style={{ color: '#666', alignSelf: 'center' }}>
            Page {page + 1} of {totalPages}
          </span>
          <button
            style={{
              ...styles.pageButton,
              ...(page >= totalPages - 1 ? styles.pageButtonDisabled : {}),
            }}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
