/**
 * Verification Badge UI Component
 *
 * Displays the verification status of a feed with visual indicators
 * and tooltip details about attestations.
 */
import { useState } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import type { VerificationLevel, Address, Timestamp, DistributionStatus, LicenseInfo } from '../catalog/types';

// =============================================================================
// Types
// =============================================================================

interface VerificationBadgeProps {
  /** Current verification level */
  level: VerificationLevel;
  /** Whether source has been verified */
  sourceVerified?: boolean;
  /** Number of community attestations */
  communityAttestations?: number;
  /** Stake amount (if stake-backed) */
  stakeAmount?: bigint;
  /** List of attesters */
  attesters?: Address[];
  /** Last verification timestamp */
  lastVerifiedAt?: Timestamp;
  /** P2P distribution status */
  distribution?: DistributionStatus;
  /** License metadata for redistribution context */
  license: LicenseInfo;
  /** Size variant */
  size?: 'small' | 'medium' | 'large';
  /** Show detailed tooltip on hover */
  showTooltip?: boolean;
  /** Click handler for expanding details */
  onClick?: () => void;
}

// =============================================================================
// Constants
// =============================================================================

const LEVEL_CONFIG: Record<VerificationLevel, {
  symbol: string;
  label: string;
  color: string;
  bgColor: string;
  description: string;
}> = {
  unverified: {
    symbol: '○',
    label: 'Unverified',
    color: 'var(--d4-text-dim)',
    bgColor: 'var(--d4-bg-elevated)',
    description: 'This feed has not been verified. Data authenticity is unconfirmed.',
  },
  source_verified: {
    symbol: '◐',
    label: 'Source Verified',
    color: 'var(--d4-color-info)',
    bgColor: 'var(--d4-paint-rgba-74-158-255-0-1)',
    description: 'Data hash matches the original source. Fetched and verified.',
  },
  community_confirmed: {
    symbol: '◑',
    label: 'Community Confirmed',
    color: 'var(--d4-paint-hex-00ff41)',
    bgColor: 'var(--d4-paint-rgba-0-255-65-0-1)',
    description: 'Multiple independent attesters have confirmed this data.',
  },
  stake_backed: {
    symbol: '●',
    label: 'Stake Backed',
    color: 'var(--d4-color-gold)',
    bgColor: 'var(--d4-paint-rgba-255-215-0-0-1)',
    description: 'Contributor has staked tokens backing data quality.',
  },
};

/**
 * Get distribution badge color based on peer count.
 */
function getDistributionColor(peerCount: number): string {
  if (peerCount === 0) return 'var(--d4-text-dim)';     // Gray - not distributed
  if (peerCount < 3) return 'var(--d4-color-gold)';    // Yellow - few peers
  return 'var(--d4-paint-hex-00ff41)';                        // Green - well distributed
}

/**
 * Get distribution badge label based on peer count.
 */
function getDistributionLabel(peerCount: number): string {
  if (peerCount === 0) return 'Not Distributed';
  if (peerCount < 3) return 'Limited Distribution';
  return 'P2P Distributed';
}

const SIZE_CONFIG: Record<'small' | 'medium' | 'large', {
  fontSize: string;
  padding: string;
  iconSize: string;
}> = {
  small: {
    fontSize: '10px',
    padding: '2px 6px',
    iconSize: '12px',
  },
  medium: {
    fontSize: '12px',
    padding: '4px 10px',
    iconSize: '16px',
  },
  large: {
    fontSize: '14px',
    padding: '6px 14px',
    iconSize: '20px',
  },
};

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    position: 'relative' as const,
    display: 'inline-block',
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    borderRadius: '4px',
    fontFamily: 'monospace',
    cursor: 'pointer',
    transition: 'transform 0.1s, box-shadow 0.1s',
    border: '1px solid',
  },
  badgeHover: {
    transform: 'scale(1.02)',
    boxShadow: '0 2px 8px var(--d4-paint-rgba-0-0-0-0-3)',
  },
  tooltip: {
    position: 'absolute' as const,
    bottom: 'calc(100% + 8px)',
    left: '50%',
    transform: 'translateX(-50%)',
    background: 'var(--d4-bg-elevated)',
    border: '1px solid var(--d4-border-default)',
    borderRadius: '6px',
    padding: '12px',
    minWidth: '250px',
    maxWidth: '320px',
    zIndex: 1000,
    boxShadow: '0 4px 16px var(--d4-paint-rgba-0-0-0-0-4)',
  },
  tooltipArrow: {
    position: 'absolute' as const,
    bottom: '-6px',
    left: '50%',
    transform: 'translateX(-50%) rotate(45deg)',
    width: '10px',
    height: '10px',
    background: 'var(--d4-bg-elevated)',
    borderRight: '1px solid #333',
    borderBottom: '1px solid #333',
  },
  tooltipHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '8px',
    paddingBottom: '8px',
    borderBottom: '1px solid #333',
  },
  tooltipTitle: {
    fontSize: '14px',
    fontWeight: 'bold',
    color: 'var(--d4-text-primary)',
    margin: 0,
  },
  tooltipDescription: {
    fontSize: '12px',
    color: 'var(--d4-text-muted)',
    lineHeight: '1.4',
    marginBottom: '12px',
  },
  tooltipStats: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '6px',
  },
  tooltipStat: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '11px',
  },
  tooltipStatLabel: {
    color: 'var(--d4-text-dim)',
  },
  tooltipStatValue: {
    color: 'var(--d4-text-secondary)',
    fontWeight: 'bold',
  },
  licenseBadge: {
    padding: '4px 6px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 'bold',
    display: 'inline-block',
  },
  progressBar: {
    display: 'flex',
    gap: '4px',
    marginTop: '12px',
  },
  progressStep: {
    flex: 1,
    height: '4px',
    borderRadius: '2px',
    background: 'var(--d4-border-default)',
  },
  progressStepActive: {
    background: 'var(--d4-paint-hex-00ff41)',
  },
};

// =============================================================================
// Sub-components
// =============================================================================

interface TooltipContentProps {
  level: VerificationLevel;
  sourceVerified?: boolean;
  communityAttestations?: number;
  stakeAmount?: bigint;
  attesters?: Address[];
  lastVerifiedAt?: Timestamp;
  distribution?: DistributionStatus;
  license?: LicenseInfo;
}

const TooltipContent: FunctionComponent<TooltipContentProps> = ({
  level,
  sourceVerified,
  communityAttestations = 0,
  stakeAmount,
  attesters = [],
  lastVerifiedAt,
  distribution,
  license,
}) => {
  const config = LEVEL_CONFIG[level];
  const levelIndex = ['unverified', 'source_verified', 'community_confirmed', 'stake_backed'].indexOf(level);

  const formatTimestamp = (ts: number) => {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatStake = (amount: bigint) => {
    const num = Number(amount);
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return num.toString();
  };

  return (
    <>
      <div style={styles.tooltipArrow} />

      <div style={styles.tooltipHeader}>
        <span style={{ fontSize: '18px', color: config.color }}>{config.symbol}</span>
        <h5 style={{ ...styles.tooltipTitle, color: config.color }}>{config.label}</h5>
      </div>

      <p style={styles.tooltipDescription}>{config.description}</p>

      <div style={styles.tooltipStats}>
        {distribution && (
          <div style={styles.tooltipStat}>
            <span style={styles.tooltipStatLabel}>P2P Distribution:</span>
            <span style={{
              ...styles.tooltipStatValue,
              color: getDistributionColor(distribution.peerCount),
            }}>
              {distribution.peerCount > 0 ? `☁ ${distribution.peerCount} peers` : '○ Not distributed'}
            </span>
          </div>
        )}

        <div style={styles.tooltipStat}>
          <span style={styles.tooltipStatLabel}>Source Verified:</span>
          <span style={styles.tooltipStatValue}>
            {sourceVerified ? '★ Yes' : '○ No'}
          </span>
        </div>

        <div style={styles.tooltipStat}>
          <span style={styles.tooltipStatLabel}>Community Attestations:</span>
          <span style={styles.tooltipStatValue}>
            {communityAttestations} {communityAttestations >= 3 ? '★' : ''}
          </span>
        </div>

        {stakeAmount !== undefined && (
          <div style={styles.tooltipStat}>
            <span style={styles.tooltipStatLabel}>Stake Amount:</span>
            <span style={{ ...styles.tooltipStatValue, color: 'var(--d4-color-gold)' }}>
              {formatStake(stakeAmount)} tokens
            </span>
          </div>
        )}

        {attesters.length > 0 && (
          <div style={styles.tooltipStat}>
            <span style={styles.tooltipStatLabel}>Attesters:</span>
            <span style={styles.tooltipStatValue}>
              {attesters.length} address{attesters.length !== 1 ? 'es' : ''}
            </span>
          </div>
        )}

        {license && (
          <div style={styles.tooltipStat}>
            <span style={styles.tooltipStatLabel}>License:</span>
            <span
              style={{
                ...styles.tooltipStatValue,
                ...styles.licenseBadge,
                background: license.redistributionAllowed ? 'var(--d4-paint-rgba-0-255-65-0-1)' : 'var(--d4-color-error-bg)',
                color: license.redistributionAllowed ? 'var(--d4-paint-hex-00ff41)' : 'var(--d4-color-error)',
              }}
              title={license.url ?? 'License information'}
            >
              {license.type} | {license.redistributionAllowed ? 'Redistribution OK' : 'Blocked'}
            </span>
          </div>
        )}

        {lastVerifiedAt && (
          <div style={styles.tooltipStat}>
            <span style={styles.tooltipStatLabel}>Last Verified:</span>
            <span style={styles.tooltipStatValue}>
              {formatTimestamp(lastVerifiedAt as number)}
            </span>
          </div>
        )}
      </div>

      {/* Progress Bar */}
      <div style={styles.progressBar}>
        {['unverified', 'source_verified', 'community_confirmed', 'stake_backed'].map((lvl, idx) => (
          <div
            key={lvl}
            style={{
              ...styles.progressStep,
              ...(idx <= levelIndex ? styles.progressStepActive : {}),
              background: idx <= levelIndex ? LEVEL_CONFIG[lvl as VerificationLevel].color : 'var(--d4-border-default)',
            }}
          />
        ))}
      </div>
    </>
  );
};

// =============================================================================
// Main Component
// =============================================================================

export const VerificationBadge: FunctionComponent<VerificationBadgeProps> = ({
  level,
  sourceVerified,
  communityAttestations,
  stakeAmount,
  attesters,
  lastVerifiedAt,
  distribution,
  size = 'medium',
  showTooltip = true,
  onClick,
}) => {
  const [isHovered, setHovered] = useState(false);
  const [showTooltipState, setShowTooltipState] = useState(false);

  const config = LEVEL_CONFIG[level];
  const sizeConfig = SIZE_CONFIG[size];
  const peerCount = distribution?.peerCount ?? 0;

  const handleMouseEnter = () => {
    setHovered(true);
    if (showTooltip) {
      setShowTooltipState(true);
    }
  };

  const handleMouseLeave = () => {
    setHovered(false);
    setShowTooltipState(false);
  };

  const handleClick = () => {
    onClick?.();
  };

  return (
    <div
      style={styles.container}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div
        style={{
          ...styles.badge,
          padding: sizeConfig.padding,
          fontSize: sizeConfig.fontSize,
          color: config.color,
          background: config.bgColor,
          borderColor: config.color,
          ...(isHovered ? styles.badgeHover : {}),
        }}
        onClick={handleClick}
        role="button"
        tabIndex={0}
        aria-label={`Verification status: ${config.label}`}
      >
        <span style={{ fontSize: sizeConfig.iconSize }}>{config.symbol}</span>
        <span>{config.label}</span>
      </div>

      {/* Tooltip */}
      {showTooltipState && showTooltip && (
        <div style={styles.tooltip}>
          <TooltipContent
            level={level}
            sourceVerified={sourceVerified}
            communityAttestations={communityAttestations}
            stakeAmount={stakeAmount}
            attesters={attesters}
            lastVerifiedAt={lastVerifiedAt}
            distribution={distribution}
          />
        </div>
      )}

      {/* P2P Distribution Badge (separate indicator) */}
      {distribution && peerCount > 0 && (
        <div
          style={{
            ...styles.badge,
            padding: sizeConfig.padding,
            fontSize: sizeConfig.fontSize,
            color: getDistributionColor(peerCount),
            background: `rgba(${peerCount >= 3 ? '0, 255, 65' : peerCount > 0 ? '255, 215, 0' : '102, 102, 102'}, 0.1)`,
            borderColor: getDistributionColor(peerCount),
            marginLeft: '6px',
          }}
          title={`Hosted by ${peerCount} peers`}
        >
          <span style={{ fontSize: sizeConfig.iconSize }}>☁</span>
          <span>{peerCount}</span>
        </div>
      )}
    </div>
  );
};

// =============================================================================
// Compact Badge (Icon Only)
// =============================================================================

interface CompactBadgeProps {
  level: VerificationLevel;
  size?: 'small' | 'medium' | 'large';
  showTooltip?: boolean;
}

export const VerificationIcon: FunctionComponent<CompactBadgeProps> = ({
  level,
  size = 'medium',
  showTooltip = true,
}) => {
  const [showTooltipState, setShowTooltipState] = useState(false);

  const config = LEVEL_CONFIG[level];
  const sizeConfig = SIZE_CONFIG[size];

  return (
    <div
      style={styles.container}
      onMouseEnter={() => showTooltip && setShowTooltipState(true)}
      onMouseLeave={() => setShowTooltipState(false)}
    >
      <span
        style={{
          fontSize: sizeConfig.iconSize,
          color: config.color,
          cursor: 'pointer',
        }}
        title={config.label}
        role="img"
        aria-label={config.label}
      >
        {config.symbol}
      </span>

      {showTooltipState && (
        <div style={{ ...styles.tooltip, minWidth: '200px' }}>
          <div style={styles.tooltipArrow} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '16px', color: config.color }}>{config.symbol}</span>
            <span style={{ color: config.color, fontWeight: 'bold' }}>{config.label}</span>
          </div>
          <p style={{ ...styles.tooltipDescription, marginTop: '8px', marginBottom: 0 }}>
            {config.description}
          </p>
        </div>
      )}
    </div>
  );
};

// =============================================================================
// Stacked Progress Indicator
// =============================================================================

interface VerificationProgressProps {
  level: VerificationLevel;
  showLabels?: boolean;
}

export const VerificationProgress: FunctionComponent<VerificationProgressProps> = ({
  level,
  showLabels = false,
}) => {
  const levels: VerificationLevel[] = ['unverified', 'source_verified', 'community_confirmed', 'stake_backed'];
  const currentIndex = levels.indexOf(level);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
      {levels.map((lvl, idx) => {
        const config = LEVEL_CONFIG[lvl];
        const isActive = idx <= currentIndex;
        const isCurrent = idx === currentIndex;

        return (
          <div
            key={lvl}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <span
              style={{
                fontSize: isCurrent ? '16px' : '12px',
                color: isActive ? config.color : 'var(--d4-border-default)',
                transition: 'color 0.2s, font-size 0.2s',
              }}
              title={config.label}
            >
              {config.symbol}
            </span>
            {showLabels && (
              <span
                style={{
                  fontSize: '9px',
                  color: isActive ? config.color : 'var(--d4-border-strong)',
                  whiteSpace: 'nowrap',
                }}
              >
                {config.label.split(' ')[0]}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default VerificationBadge;
