/**
 * NetworkOverview - Aggregate stats cards for the dashboard header
 */

import type { NetworkStats } from '../hooks/useNetworkStats';

// =============================================================================
// Types
// =============================================================================

interface Props {
  stats: NetworkStats | null;
  isLoading: boolean;
}

interface StatCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  color?: string;
  isLoading?: boolean;
}

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '12px',
    marginBottom: '24px',
  },
  card: {
    background: '#0f0f0f',
    border: '1px solid #222',
    borderRadius: '8px',
    padding: '16px',
    textAlign: 'center' as const,
  },
  cardLabel: {
    fontSize: '11px',
    color: '#666',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
    marginBottom: '8px',
  },
  cardValue: {
    fontSize: '28px',
    fontWeight: 600,
    lineHeight: 1,
    marginBottom: '4px',
  },
  cardSubValue: {
    fontSize: '11px',
    color: '#666',
  },
  loading: {
    color: '#444',
  },
};

// =============================================================================
// Components
// =============================================================================

function StatCard({ label, value, subValue, color = '#daf902', isLoading }: StatCardProps) {
  return (
    <div style={styles.card}>
      <div style={styles.cardLabel}>{label}</div>
      <div style={{ ...styles.cardValue, color: isLoading ? '#444' : color }}>
        {isLoading ? '-' : value}
      </div>
      {subValue && <div style={styles.cardSubValue}>{subValue}</div>}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

// =============================================================================
// Main Component
// =============================================================================

export function NetworkOverview({ stats, isLoading }: Props) {
  const peers = stats?.discovery?.connectedPeers ?? 0;
  const totalPeers = stats?.discovery?.totalPeers ?? 0;
  const dhtContent = stats?.dht?.contentHashes ?? 0;
  const dhtProviders = stats?.dht?.totalProviders ?? 0;
  const meshPeers = stats?.mesh?.directPeers ?? 0;
  const meshKnown = stats?.mesh?.knownPeers ?? 0;
  const successRate = stats?.transfer?.successRate ?? 0;
  const totalRequests = stats?.transfer?.totalRequests ?? 0;
  const storageItems = stats?.storage?.totalItems ?? 0;
  const storageBytes = stats?.storage?.totalBytes ?? 0;
  const receiptsTotal = stats?.receipts?.total ?? 0;
  const receiptsSettled = stats?.receipts?.settled ?? 0;

  return (
    <div style={styles.container}>
      <StatCard
        label="Peers"
        value={peers}
        subValue={`${totalPeers} known`}
        color="#7fff7f"
        isLoading={isLoading}
      />
      <StatCard
        label="DHT"
        value={dhtContent}
        subValue={`${dhtProviders} providers`}
        color="#00eeee"
        isLoading={isLoading}
      />
      <StatCard
        label="Mesh"
        value={meshPeers}
        subValue={`${meshKnown} known`}
        color="#daf902"
        isLoading={isLoading}
      />
      <StatCard
        label="Transfers"
        value={formatPercent(successRate)}
        subValue={`${totalRequests} total`}
        color={successRate >= 0.9 ? '#7fff7f' : successRate >= 0.5 ? '#daf902' : '#ff4444'}
        isLoading={isLoading}
      />
      <StatCard
        label="Storage"
        value={formatBytes(storageBytes)}
        subValue={`${storageItems} items`}
        color="#ccc"
        isLoading={isLoading}
      />
      <StatCard
        label="Receipts"
        value={receiptsTotal}
        subValue={`${receiptsSettled} settled`}
        color="#daf902"
        isLoading={isLoading}
      />
    </div>
  );
}
