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
// Styles - Using CSS classes from design system
// =============================================================================

// =============================================================================
// Components
// =============================================================================

function StatCard({ label, value, subValue, color = 'var(--d4-color-lime)', isLoading }: StatCardProps) {
  return (
    <div className="d4-stat-card">
      <div className="d4-stat-card__label">{label}</div>
      <div
        className="d4-stat-card__value"
        style={{ color: isLoading ? 'var(--d4-border-strong)' : color }}
      >
        {isLoading ? '-' : value}
      </div>
      {subValue && <div className="d4-stat-card__sub">{subValue}</div>}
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
  // Use mesh peers as the primary peer count (discovery is legacy)
  const meshPeers = stats?.mesh?.directPeers ?? 0;
  const meshKnown = stats?.mesh?.knownPeers ?? 0;
  const dhtContent = stats?.dht?.contentHashes ?? 0;
  const dhtProviders = stats?.dht?.totalProviders ?? 0;
  const successRate = stats?.transfer?.successRate ?? 0;
  const totalRequests = stats?.transfer?.totalRequests ?? 0;
  const storageItems = stats?.storage?.totalItems ?? 0;
  const storageBytes = stats?.storage?.totalBytes ?? 0;
  const receiptsTotal = stats?.receipts?.total ?? 0;
  const receiptsSettled = stats?.receipts?.settled ?? 0;

  // Dynamic color for transfer success rate
  const getTransferColor = () => {
    if (successRate >= 0.9) return 'var(--d4-color-success)';
    if (successRate >= 0.5) return 'var(--d4-color-lime)';
    return 'var(--d4-color-error)';
  };

  return (
    <div className="d4-stat-grid">
      <StatCard
        label="Connected"
        value={meshPeers}
        subValue={`${meshKnown} known`}
        color="var(--d4-color-success)"
        isLoading={isLoading}
      />
      <StatCard
        label="DHT"
        value={dhtContent}
        subValue={`${dhtProviders} providers`}
        color="var(--d4-color-cyan)"
        isLoading={isLoading}
      />
      <StatCard
        label="Transfers"
        value={formatPercent(successRate)}
        subValue={`${totalRequests} total`}
        color={getTransferColor()}
        isLoading={isLoading}
      />
      <StatCard
        label="Storage"
        value={formatBytes(storageBytes)}
        subValue={`${storageItems} items`}
        color="var(--d4-text-secondary)"
        isLoading={isLoading}
      />
      <StatCard
        label="Receipts"
        value={receiptsTotal}
        subValue={`${receiptsSettled} settled`}
        color="var(--d4-color-lime)"
        isLoading={isLoading}
      />
    </div>
  );
}
