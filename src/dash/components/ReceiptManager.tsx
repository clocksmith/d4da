/**
 * ReceiptManager - View and manage transfer receipts
 *
 * Uses persistent IndexedDB-backed storage for receipts.
 * Supports batch settlement on Base L2.
 */

import { useState, useEffect, useMemo } from 'preact/hooks';
import type { TransferReceipt } from '../../catalog/types';
import { getPersistentReceiptStorage } from '../../network/persistent-receipts';

// =============================================================================
// Types
// =============================================================================

interface Props {
  refreshKey: number;
}

type SettlementFilter = 'all' | 'settled' | 'unsettled';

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

  // Fetch receipts from persistent IndexedDB storage
  useEffect(() => {
    const fetchReceipts = async () => {
      try {
        const storage = getPersistentReceiptStorage();
        const allReceipts = await storage.getAll();
        setReceipts(allReceipts);
      } catch (err) {
        console.warn('[ReceiptManager] Failed to fetch receipts:', err);
        setReceipts([]);
      }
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
      <div>
        <div className="d4-empty">
          <p className="d4-empty__title">No receipts recorded yet</p>
          <p className="d4-empty__description">
            Transfer receipts will appear here as data is exchanged on the network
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
          <span className="d4-text-dim">Total:</span>
          <span className="d4-mono">{stats.total}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Settled:</span>
          <span className="d4-mono d4-text-success">{stats.settled}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Unsettled:</span>
          <span className="d4-mono d4-text-warning">{stats.unsettled}</span>
        </div>
        <div className="d4-flex d4-gap-4">
          <span className="d4-text-dim">Total Volume:</span>
          <span className="d4-mono">{formatBytes(stats.totalBytes)}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="d4-table-controls">
        <input
          type="text"
          placeholder="Search by hash, feed, or address..."
          className="d4-input"
          value={search}
          onInput={(e) => {
            setSearch((e.target as HTMLInputElement).value);
            setPage(0);
          }}
        />
        <select
          className="d4-select"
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
          className="d4-btn d4-btn--primary"
          onClick={handleSettleBatch}
          disabled={unsettledSelected.length === 0}
        >
          Settle ({unsettledSelected.length})
        </button>
        <button className="d4-btn" onClick={handleExport}>
          Export
        </button>
      </div>

      {/* Table */}
      <table className="d4-table">
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                className="d4-checkbox"
                checked={selectedIds.size === paginatedReceipts.length && paginatedReceipts.length > 0}
                onChange={handleSelectAll}
              />
            </th>
            <th>Time</th>
            <th>Data Hash</th>
            <th>From</th>
            <th>To</th>
            <th>Size</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {paginatedReceipts.map((receipt) => (
            <tr key={receipt.id}>
              <td>
                <input
                  type="checkbox"
                  className="d4-checkbox"
                  checked={selectedIds.has(receipt.id)}
                  onChange={() => handleSelect(receipt.id)}
                />
              </td>
              <td>{formatTime(receipt.timestamp)}</td>
              <td className="d4-td--hash">{truncateHash(receipt.dataHash)}</td>
              <td className="d4-td--peer">{truncateHash(receipt.from)}</td>
              <td className="d4-td--peer">{truncateHash(receipt.to)}</td>
              <td>{formatBytes(receipt.sizeBytes)}</td>
              <td className={receipt.settled ? 'd4-text-success' : 'd4-text-warning'}>
                {receipt.settled ? (
                  <a
                    href={`https://basescan.org/tx/${receipt.settlementTx}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="d4-text-cyan"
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
        <div className="d4-pagination">
          <button
            className="d4-btn d4-btn--sm"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
          >
            Previous
          </button>
          <span className="d4-text-dim" style={{ alignSelf: 'center' }}>
            Page {page + 1} of {totalPages}
          </span>
          <button
            className="d4-btn d4-btn--sm"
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
