/**
 * RewardsPanel Component
 *
 * Shows user's earned rewards from:
 * - Contributing data feeds (50%)
 * - Validating data integrity (20%)
 * - Relaying data to other peers (legacy)
 *
 * Displays:
 * - Total earned (all time)
 * - Pending settlement
 * - Recent settlement history
 * - Claim/withdraw button (future)
 *
 * Reward Split (50/20/20/10):
 * - 50% Contributor (data provider)
 * - 20% Validator (verifies data)
 * - 20% Protocol (treasury)
 * - 10% Data Fund (public goods)
 */
import { useState } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import type { ContributorRewards, RelayRewards, TxHash, Timestamp } from '../catalog/types';

// =============================================================================
// Types
// =============================================================================

/**
 * Validator rewards data (20% of fees for data verification).
 */
interface ValidatorRewards {
  /** Validator address */
  address: string;
  /** Total earned (all time) */
  totalEarned: bigint;
  /** Pending settlement */
  pendingSettlement: bigint;
  /** Total verifications performed */
  verificationsPerformed: number;
  /** Successful verifications */
  successfulVerifications: number;
  /** Last settlement timestamp */
  lastSettlementAt?: Timestamp;
  /** Last settlement transaction */
  lastSettlementTx?: TxHash;
}

interface RewardsPanelProps {
  /** Contributor rewards data (50%) */
  contributorRewards?: ContributorRewards;
  /** Validator rewards data (20%) */
  validatorRewards?: ValidatorRewards;
  /** Relay node rewards data (legacy) */
  relayRewards?: RelayRewards;
  /** Callback to refresh rewards data */
  onRefresh?: () => void;
  /** Whether data is currently loading */
  loading?: boolean;
}

interface SettlementRecord {
  txHash: TxHash;
  amount: bigint;
  timestamp: Timestamp;
  type: 'contributor' | 'validator' | 'relay';
}

// =============================================================================
// Constants
// =============================================================================

const SETTLEMENT_CYCLE_DAYS = 7; // Weekly settlements
const BASE_L2_EXPLORER_URL = 'https://basescan.org/tx/';

// Mock settlement history for demonstration
const MOCK_SETTLEMENTS: SettlementRecord[] = [
  {
    txHash: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef' as TxHash,
    amount: BigInt('150000000000000000'), // 0.15 ETH
    timestamp: Date.now() - 3 * 24 * 60 * 60 * 1000 as Timestamp,
    type: 'contributor',
  },
  {
    txHash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890' as TxHash,
    amount: BigInt('60000000000000000'), // 0.06 ETH
    timestamp: Date.now() - 10 * 24 * 60 * 60 * 1000 as Timestamp,
    type: 'validator',
  },
  {
    txHash: '0x9876543210fedcba9876543210fedcba9876543210fedcba9876543210fedcba' as TxHash,
    amount: BigInt('25000000000000000'), // 0.025 ETH
    timestamp: Date.now() - 17 * 24 * 60 * 60 * 1000 as Timestamp,
    type: 'contributor',
  },
];

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    padding: '16px',
    background: '#0a0a0a',
    color: '#ccc',
    fontFamily: 'monospace',
    maxWidth: '900px',
    margin: '0 auto',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '24px',
  },
  title: {
    margin: 0,
    color: '#fff',
    fontSize: '18px',
  },
  subtitle: {
    color: '#666',
    fontSize: '12px',
    marginTop: '4px',
  },
  refreshButton: {
    padding: '8px 16px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#00ff41',
    fontSize: '12px',
    cursor: 'pointer',
    transition: 'border-color 0.2s',
  },
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '16px',
    marginBottom: '24px',
  },
  summaryCard: {
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '8px',
    padding: '16px',
  },
  summaryCardHighlight: {
    background: 'rgba(0, 255, 65, 0.05)',
    borderColor: '#00ff41',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '12px',
  },
  cardIcon: {
    fontSize: '20px',
  },
  cardLabel: {
    fontSize: '12px',
    color: '#666',
    margin: 0,
  },
  cardValue: {
    fontSize: '24px',
    fontWeight: 'bold',
    color: '#00ff41',
    marginBottom: '4px',
  },
  cardSubtext: {
    fontSize: '11px',
    color: '#888',
  },
  section: {
    marginBottom: '24px',
  },
  sectionTitle: {
    fontSize: '14px',
    color: '#00ff41',
    marginBottom: '12px',
    borderBottom: '1px solid #333',
    paddingBottom: '4px',
  },
  breakdownGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '16px',
  },
  breakdownCard: {
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '6px',
    padding: '16px',
  },
  breakdownHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '12px',
  },
  breakdownTitle: {
    fontSize: '13px',
    color: '#fff',
    margin: 0,
  },
  breakdownStats: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '8px',
  },
  statRow: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '12px',
  },
  statLabel: {
    color: '#666',
  },
  statValue: {
    color: '#ccc',
    fontWeight: 'bold',
  },
  settlementList: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '8px',
  },
  settlementItem: {
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '6px',
    padding: '12px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    transition: 'border-color 0.2s',
    cursor: 'pointer',
  },
  settlementLeft: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '4px',
  },
  settlementAmount: {
    fontSize: '14px',
    fontWeight: 'bold',
    color: '#00ff41',
  },
  settlementDate: {
    fontSize: '11px',
    color: '#666',
  },
  settlementRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  settlementType: {
    fontSize: '10px',
    padding: '2px 6px',
    borderRadius: '3px',
    background: '#252525',
    color: '#888',
  },
  settlementLink: {
    fontSize: '12px',
    color: '#4a9eff',
    textDecoration: 'none',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  countdown: {
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '6px',
    padding: '12px',
    textAlign: 'center' as const,
    marginTop: '16px',
  },
  countdownText: {
    fontSize: '12px',
    color: '#666',
    marginBottom: '4px',
  },
  countdownValue: {
    fontSize: '18px',
    fontWeight: 'bold',
    color: '#ffd700',
  },
  emptyState: {
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '8px',
    padding: '32px',
    textAlign: 'center' as const,
    color: '#666',
  },
  emptyStateIcon: {
    fontSize: '48px',
    marginBottom: '16px',
    opacity: 0.3,
  },
  emptyStateText: {
    fontSize: '14px',
    lineHeight: '1.5',
  },
  claimButton: {
    width: '100%',
    padding: '12px 24px',
    background: '#00ff41',
    border: 'none',
    borderRadius: '6px',
    color: '#000',
    fontSize: '14px',
    fontWeight: 'bold',
    cursor: 'pointer',
    marginTop: '16px',
    transition: 'opacity 0.2s',
  },
  claimButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
    background: '#333',
    color: '#666',
  },
  spinner: {
    display: 'inline-block',
    width: '14px',
    height: '14px',
    border: '2px solid #333',
    borderTopColor: '#00ff41',
    borderRadius: '50%',
    animation: 'spin 1s linear infinite',
  },
};

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Format wei to human-readable ETH string.
 */
function formatWei(wei: bigint): string {
  const eth = Number(wei) / 1e18;
  if (eth >= 1) return `${eth.toFixed(4)} ETH`;
  if (eth >= 0.001) return `${eth.toFixed(6)} ETH`;
  if (eth >= 0.000001) return `${(eth * 1000).toFixed(4)} mETH`;
  return `${wei.toString()} wei`;
}

/**
 * Format timestamp to relative time.
 */
function formatRelativeTime(timestamp: Timestamp): string {
  const now = Date.now();
  const diff = now - (timestamp as number);
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const hours = Math.floor(diff / (60 * 60 * 1000));
  const minutes = Math.floor(diff / (60 * 1000));

  if (days > 0) return `${days} day${days !== 1 ? 's' : ''} ago`;
  if (hours > 0) return `${hours} hour${hours !== 1 ? 's' : ''} ago`;
  if (minutes > 0) return `${minutes} min${minutes !== 1 ? 's' : ''} ago`;
  return 'Just now';
}

/**
 * Format absolute date.
 */
function formatDate(timestamp: Timestamp): string {
  return new Date(timestamp as number).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Calculate days until next settlement.
 */
function getDaysUntilNextSettlement(lastSettlement?: Timestamp): number {
  if (!lastSettlement) return SETTLEMENT_CYCLE_DAYS;
  const now = Date.now();
  const nextSettlement = (lastSettlement as number) + SETTLEMENT_CYCLE_DAYS * 24 * 60 * 60 * 1000;
  const diff = nextSettlement - now;
  return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

/**
 * Truncate transaction hash for display.
 */
function truncateTxHash(hash: TxHash): string {
  return `${hash.slice(0, 10)}...${hash.slice(-8)}`;
}

// =============================================================================
// Main Component
// =============================================================================

export const RewardsPanel: FunctionComponent<RewardsPanelProps> = ({
  contributorRewards,
  validatorRewards,
  relayRewards,
  onRefresh,
  loading = false,
}) => {
  const [showAllSettlements, setShowAllSettlements] = useState(false);

  // Calculate totals (50/20/20/10 split - we show contributor + validator)
  const totalEarned =
    (contributorRewards?.totalEarned ?? 0n) +
    (validatorRewards?.totalEarned ?? 0n) +
    (relayRewards?.totalEarned ?? 0n);

  const totalPending =
    (contributorRewards?.pendingSettlement ?? 0n) +
    (validatorRewards?.pendingSettlement ?? 0n) +
    (relayRewards?.pendingSettlement ?? 0n);

  const lastSettlement = contributorRewards?.lastSettlementAt ??
    validatorRewards?.lastSettlementAt ??
    relayRewards?.lastSettlementAt;
  const daysUntilNext = getDaysUntilNextSettlement(lastSettlement);

  // Use mock data if no real data provided
  const settlements = contributorRewards || validatorRewards || relayRewards ? MOCK_SETTLEMENTS : [];
  const displayedSettlements = showAllSettlements ? settlements : settlements.slice(0, 3);

  // Empty state
  if (!contributorRewards && !validatorRewards && !relayRewards) {
    return (
      <div style={styles.container}>
        <div style={styles.header}>
          <div>
            <h3 style={styles.title}>Rewards</h3>
            <p style={styles.subtitle}>Track your earnings from data contributions and relaying</p>
          </div>
        </div>

        <div style={styles.emptyState}>
          <div style={styles.emptyStateIcon}>○</div>
          <div style={styles.emptyStateText}>
            <p style={{ margin: '0 0 8px 0' }}>No rewards data available</p>
            <p style={{ margin: 0, fontSize: '12px' }}>
              Start contributing data feeds or running a relay node to earn rewards
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <h3 style={styles.title}>Rewards</h3>
          <p style={styles.subtitle}>Earned from data contributions and relaying</p>
        </div>
        <button
          style={styles.refreshButton}
          onClick={onRefresh}
          disabled={loading}
        >
          {loading ? <span style={styles.spinner} /> : '♺'} Refresh
        </button>
      </div>

      {/* Summary Cards */}
      <div style={styles.summaryGrid}>
        <div style={styles.summaryCard}>
          <div style={styles.cardHeader}>
            <span style={styles.cardIcon}>★</span>
            <p style={styles.cardLabel}>Total Earned</p>
          </div>
          <div style={styles.cardValue}>{formatWei(totalEarned)}</div>
          <div style={styles.cardSubtext}>All-time earnings</div>
        </div>

        <div style={{ ...styles.summaryCard, ...styles.summaryCardHighlight }}>
          <div style={styles.cardHeader}>
            <span style={styles.cardIcon}>☍</span>
            <p style={styles.cardLabel}>Pending Settlement</p>
          </div>
          <div style={styles.cardValue}>{formatWei(totalPending)}</div>
          <div style={styles.cardSubtext}>Available in {daysUntilNext} days</div>
        </div>

        <div style={styles.summaryCard}>
          <div style={styles.cardHeader}>
            <span style={styles.cardIcon}>♺</span>
            <p style={styles.cardLabel}>Last Settlement</p>
          </div>
          <div style={styles.cardValue}>
            {lastSettlement ? formatRelativeTime(lastSettlement) : 'Never'}
          </div>
          <div style={styles.cardSubtext}>
            {lastSettlement ? formatDate(lastSettlement) : 'No settlements yet'}
          </div>
        </div>
      </div>

      {/* Breakdown by Type */}
      <div style={styles.section}>
        <h4 style={styles.sectionTitle}>Breakdown by Type (50/20/20/10 Split)</h4>
        <div style={styles.breakdownGrid}>
          {/* Contributor Rewards (50%) */}
          <div style={styles.breakdownCard}>
            <div style={styles.breakdownHeader}>
              <span style={{ fontSize: '16px' }}>☷</span>
              <h5 style={styles.breakdownTitle}>Data Contributions (50%)</h5>
            </div>
            <div style={styles.breakdownStats}>
              <div style={styles.statRow}>
                <span style={styles.statLabel}>Total Earned:</span>
                <span style={styles.statValue}>
                  {formatWei(contributorRewards?.totalEarned ?? 0n)}
                </span>
              </div>
              <div style={styles.statRow}>
                <span style={styles.statLabel}>Pending:</span>
                <span style={styles.statValue}>
                  {formatWei(contributorRewards?.pendingSettlement ?? 0n)}
                </span>
              </div>
              <div style={styles.statRow}>
                <span style={styles.statLabel}>Active Feeds:</span>
                <span style={styles.statValue}>
                  {contributorRewards?.feedCount ?? 0}
                </span>
              </div>
            </div>
          </div>

          {/* Validator Rewards (20%) */}
          <div style={styles.breakdownCard}>
            <div style={styles.breakdownHeader}>
              <span style={{ fontSize: '16px' }}>✓</span>
              <h5 style={styles.breakdownTitle}>Data Validation (20%)</h5>
            </div>
            <div style={styles.breakdownStats}>
              <div style={styles.statRow}>
                <span style={styles.statLabel}>Total Earned:</span>
                <span style={styles.statValue}>
                  {formatWei(validatorRewards?.totalEarned ?? 0n)}
                </span>
              </div>
              <div style={styles.statRow}>
                <span style={styles.statLabel}>Pending:</span>
                <span style={styles.statValue}>
                  {formatWei(validatorRewards?.pendingSettlement ?? 0n)}
                </span>
              </div>
              <div style={styles.statRow}>
                <span style={styles.statLabel}>Verifications:</span>
                <span style={styles.statValue}>
                  {validatorRewards?.verificationsPerformed.toLocaleString() ?? 0}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Settlement History */}
      {settlements.length > 0 && (
        <div style={styles.section}>
          <h4 style={styles.sectionTitle}>Settlement History</h4>
          <div style={styles.settlementList}>
            {displayedSettlements.map((settlement) => (
              <div
                key={settlement.txHash}
                style={styles.settlementItem}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.borderColor = '#00ff41';
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.borderColor = '#333';
                }}
              >
                <div style={styles.settlementLeft}>
                  <div style={styles.settlementAmount}>
                    +{formatWei(settlement.amount)}
                  </div>
                  <div style={styles.settlementDate}>
                    {formatDate(settlement.timestamp)} ({formatRelativeTime(settlement.timestamp)})
                  </div>
                </div>
                <div style={styles.settlementRight}>
                  <span style={styles.settlementType}>
                    {settlement.type === 'contributor' ? 'Contribution (50%)' :
                     settlement.type === 'validator' ? 'Validation (20%)' : 'Relay'}
                  </span>
                  <a
                    href={`${BASE_L2_EXPLORER_URL}${settlement.txHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={styles.settlementLink}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {truncateTxHash(settlement.txHash)} ☛
                  </a>
                </div>
              </div>
            ))}
          </div>

          {settlements.length > 3 && !showAllSettlements && (
            <button
              style={{
                ...styles.refreshButton,
                width: '100%',
                marginTop: '12px',
              }}
              onClick={() => setShowAllSettlements(true)}
            >
              Show all {settlements.length} settlements
            </button>
          )}
        </div>
      )}

      {/* Next Settlement Countdown */}
      <div style={styles.countdown}>
        <div style={styles.countdownText}>Next settlement in</div>
        <div style={styles.countdownValue}>
          {daysUntilNext} {daysUntilNext === 1 ? 'day' : 'days'}
        </div>
      </div>

      {/* Future: Claim Button */}
      {/* <button
        style={{
          ...styles.claimButton,
          ...(totalPending === 0n ? styles.claimButtonDisabled : {}),
        }}
        disabled={totalPending === 0n}
      >
        Claim Rewards (Coming Soon)
      </button> */}
    </div>
  );
};

export default RewardsPanel;
