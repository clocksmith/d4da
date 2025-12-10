/**
 * ReceiptManager - View and manage transfer receipts
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import type { TransferReceipt } from '../../catalog/types';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
}

type SettlementFilter = 'all' | 'settled' | 'unsettled';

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
  button: {
    padding: '8px 16px',
    background: '#daf902',
    border: 'none',
    borderRadius: '4px',
    color: '#000',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 600,
  },
  buttonDisabled: {
    background: '#333',
    color: '#666',
    cursor: 'not-allowed',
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
  address: {
    fontFamily: 'monospace',
    color: '#daf902',
  },
  settled: {
    color: '#7fff7f',
  },
  unsettled: {
    color: '#ffcc00',
  },
  txLink: {
    color: '#00eeee',
    textDecoration: 'none',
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
  checkbox: {
    width: '16px',
    height: '16px',
    cursor: 'pointer',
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
  pageButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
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
  return new Date(timestamp).toLocaleString();
}

// =============================================================================
// Component
// =============================================================================

export function ReceiptManager({ refreshKey }: Props) {
  const [receipts, setReceipts] = useState<TransferReceipt[]>([]);
  const [search, setSearch] = useState('');
  const [settlementFilter, setSettlementFilter] = useState<SettlementFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const pageSize = 20;

  // Fetch receipts from storage
  useEffect(() => {
    const fetchReceipts = async () => {
      // TODO: Fetch from receipt storage
      // For now, return empty
      setReceipts([]);
    };

    fetchReceipts();
  }, [refreshKey]);

  const filteredReceipts = useMemo(() => {
    let result = [...receipts];

    if (search) {
      const searchLower = search.toLowerCase();
      result = result.filter(
        (r) =>
          r.dataHash.toLowerCase().includes(searchLower) ||
          r.feedId.toLowerCase().includes(searchLower) ||
          r.from.toLowerCase().includes(searchLower) ||
          r.to.toLowerCase().includes(searchLower)
      );
    }

    if (settlementFilter !== 'all') {
      result = result.filter((r) => (settlementFilter === 'settled' ? r.settled : !r.settled));
    }

    return result.sort((a, b) => b.timestamp - a.timestamp);
  }, [receipts, search, settlementFilter]);

  const paginatedReceipts = useMemo(() => {
    const start = page * pageSize;
    return filteredReceipts.slice(start, start + pageSize);
  }, [filteredReceipts, page]);

  const totalPages = Math.ceil(filteredReceipts.length / pageSize);

  const stats = useMemo(() => {
    const total = receipts.length;
    const settled = receipts.filter((r) => r.settled).length;
    const unsettled = total - settled;
    const totalBytes = receipts.reduce((sum, r) => sum + r.sizeBytes, 0);

    return { total, settled, unsettled, totalBytes };
  }, [receipts]);

  const handleSelectAll = () => {
    if (selectedIds.size === paginatedReceipts.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(paginatedReceipts.map((r) => r.id)));
    }
  };

  const handleSelect = (id: string) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedIds(newSelected);
  };

  const handleSettleBatch = async () => {
    // TODO: Implement batch settlement
    console.log('Settling receipts:', Array.from(selectedIds));
    alert('Batch settlement not yet implemented');
  };

  const handleExport = () => {
    const exportData = filteredReceipts.map((r) => ({
      id: r.id,
      dataHash: r.dataHash,
      feedId: r.feedId,
      from: r.from,
      to: r.to,
      sizeBytes: r.sizeBytes,
      timestamp: r.timestamp,
      settled: r.settled,
      settlementTx: r.settlementTx,
    }));

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `d4da-receipts-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const unsettledSelected = Array.from(selectedIds).filter((id) => {
    const receipt = receipts.find((r) => r.id === id);
    return receipt && !receipt.settled;
  });

  if (receipts.length === 0) {
    return (
      <div style={styles.container}>
        <div style={styles.empty}>
          <p>No receipts recorded yet</p>
          <p style={{ marginTop: '8px', fontSize: '12px' }}>
            Transfer receipts will appear here as data is exchanged on the network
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
          <span style={styles.statLabel}>Settled:</span>
          <span style={{ ...styles.statValue, color: '#7fff7f' }}>{stats.settled}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Unsettled:</span>
          <span style={{ ...styles.statValue, color: '#ffcc00' }}>{stats.unsettled}</span>
        </div>
        <div style={styles.statItem}>
          <span style={styles.statLabel}>Total Volume:</span>
          <span style={styles.statValue}>{formatBytes(stats.totalBytes)}</span>
        </div>
      </div>

      {/* Controls */}
      <div style={styles.controls}>
        <input
          type="text"
          placeholder="Search by hash, feed, or address..."
          style={styles.search}
          value={search}
          onInput={(e) => {
            setSearch((e.target as HTMLInputElement).value);
            setPage(0);
          }}
        />
        <select
          style={styles.filter}
          value={settlementFilter}
          onChange={(e) => {
            setSettlementFilter((e.target as HTMLSelectElement).value as SettlementFilter);
            setPage(0);
          }}
        >
          <option value="all">All Receipts</option>
          <option value="settled">Settled</option>
          <option value="unsettled">Unsettled</option>
        </select>
        <button
          style={{
            ...styles.button,
            ...(unsettledSelected.length === 0 ? styles.buttonDisabled : {}),
          }}
          onClick={handleSettleBatch}
          disabled={unsettledSelected.length === 0}
        >
          Settle ({unsettledSelected.length})
        </button>
        <button
          style={{ ...styles.button, background: '#1a1a1a', color: '#ccc', border: '1px solid #333' }}
          onClick={handleExport}
        >
          Export
        </button>
      </div>

      {/* Table */}
      <table style={styles.table}>
        <thead>
          <tr>
            <th style={styles.th}>
              <input
                type="checkbox"
                style={styles.checkbox}
                checked={selectedIds.size === paginatedReceipts.length && paginatedReceipts.length > 0}
                onChange={handleSelectAll}
              />
            </th>
            <th style={styles.th}>Time</th>
            <th style={styles.th}>Data Hash</th>
            <th style={styles.th}>From</th>
            <th style={styles.th}>To</th>
            <th style={styles.th}>Size</th>
            <th style={styles.th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {paginatedReceipts.map((receipt) => (
            <tr key={receipt.id}>
              <td style={styles.td}>
                <input
                  type="checkbox"
                  style={styles.checkbox}
                  checked={selectedIds.has(receipt.id)}
                  onChange={() => handleSelect(receipt.id)}
                />
              </td>
              <td style={styles.td}>{formatTime(receipt.timestamp)}</td>
              <td style={{ ...styles.td, ...styles.hash }}>{truncateHash(receipt.dataHash)}</td>
              <td style={{ ...styles.td, ...styles.address }}>{truncateHash(receipt.from)}</td>
              <td style={{ ...styles.td, ...styles.address }}>{truncateHash(receipt.to)}</td>
              <td style={styles.td}>{formatBytes(receipt.sizeBytes)}</td>
              <td style={{ ...styles.td, ...(receipt.settled ? styles.settled : styles.unsettled) }}>
                {receipt.settled ? (
                  <a
                    href={`https://basescan.org/tx/${receipt.settlementTx}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={styles.txLink}
                  >
                    Settled
                  </a>
                ) : (
                  'Unsettled'
                )}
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
