/**
 * Contributor License Agreement Component
 *
 * Provides UX feedback for license acceptance in the data contribution flow.
 * Shows CC0/public domain dedication terms and stores acceptance in localStorage.
 */
import { h, FunctionComponent, Fragment } from 'preact';
import { useState, useEffect, useCallback } from 'preact/hooks';
import type { LicenseType, Address } from '../catalog/types';

// =============================================================================
// Constants
// =============================================================================

const LICENSE_STORAGE_KEY = 'd4da:license:acceptance';

/** License terms for CC0 public domain dedication. */
const CC0_TERMS = `By contributing data to D4DA, you agree to dedicate your contribution to the public domain under the CC0 1.0 Universal Public Domain Dedication.

You waive all copyright and related rights to the extent permitted by law. Anyone may copy, modify, distribute, and use your contribution for any purpose, commercial or non-commercial, without asking permission.

You represent that:
- You have the right to contribute this data
- The data does not infringe on any third-party rights
- You understand this dedication is irrevocable`;

/** Short summary for inline display. */
const CC0_SUMMARY = 'CC0 1.0 Universal: Unrestricted public domain dedication';

// =============================================================================
// Types
// =============================================================================

export interface LicenseAcceptance {
  /** Wallet address that accepted. */
  address: string;
  /** License type accepted. */
  licenseType: LicenseType;
  /** Timestamp of acceptance (Unix ms). */
  acceptedAt: number;
  /** Version of terms accepted. */
  termsVersion: string;
}

export interface ContributorLicenseAgreementProps {
  /** Connected wallet address (required for acceptance). */
  walletAddress?: string;
  /** Currently selected license type. */
  selectedLicenseType: LicenseType;
  /** Whether redistribution is allowed. */
  redistributionAllowed: boolean;
  /** Callback when license is accepted/rejected. */
  onAcceptanceChange: (accepted: boolean) => void;
  /** Whether to show the full terms (expanded view). */
  expanded?: boolean;
}

export interface LicenseBadgeProps {
  /** License type to display. */
  licenseType: LicenseType;
  /** Whether redistribution is allowed. */
  redistributionAllowed: boolean;
  /** Badge size variant. */
  size?: 'small' | 'medium';
}

// =============================================================================
// Storage Helpers
// =============================================================================

/**
 * Get stored license acceptances from localStorage.
 */
function getStoredAcceptances(): Record<string, LicenseAcceptance> {
  try {
    const stored = localStorage.getItem(LICENSE_STORAGE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
}

/**
 * Store a license acceptance in localStorage.
 */
function storeAcceptance(acceptance: LicenseAcceptance): void {
  try {
    const existing = getStoredAcceptances();
    existing[acceptance.address] = acceptance;
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // localStorage unavailable - graceful degradation
  }
}

/**
 * Check if a wallet has previously accepted the license.
 */
export function hasAcceptedLicense(
  address: string,
  licenseType: LicenseType
): boolean {
  const acceptances = getStoredAcceptances();
  const acceptance = acceptances[address.toLowerCase()];
  return acceptance?.licenseType === licenseType && acceptance?.termsVersion === '1.0';
}

/**
 * Get the acceptance record for a wallet address.
 */
export function getAcceptanceRecord(address: string): LicenseAcceptance | null {
  const acceptances = getStoredAcceptances();
  return acceptances[address.toLowerCase()] || null;
}

// =============================================================================
// License Badge Component
// =============================================================================

/**
 * Badge indicating license status for contributed data.
 */
export const LicenseBadge: FunctionComponent<LicenseBadgeProps> = ({
  licenseType,
  redistributionAllowed,
  size = 'medium',
}) => {
  const isPublicDomain = licenseType === 'cc0' || licenseType === 'public_domain';
  const isRestrictive = licenseType === 'api_tos' || licenseType === 'unknown';

  const badgeColor = isPublicDomain
    ? '#00ff41'  // Green for public domain
    : redistributionAllowed
      ? '#4fc3f7'  // Blue for redistributable
      : '#ffa726'; // Orange for restricted

  const badgeIcon = isPublicDomain
    ? '[PD]'
    : redistributionAllowed
      ? '[+]'
      : '[!]';

  const badgeLabel = isPublicDomain
    ? (licenseType === 'cc0' ? 'CC0' : 'Public Domain')
    : isRestrictive
      ? (licenseType === 'unknown' ? 'Unknown' : 'API ToS')
      : licenseType.toUpperCase().replace('_', '-');

  const styles = {
    badge: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: size === 'small' ? '4px' : '6px',
      padding: size === 'small' ? '2px 6px' : '4px 8px',
      backgroundColor: `${badgeColor}22`,
      border: `1px solid ${badgeColor}`,
      borderRadius: '3px',
      fontSize: size === 'small' ? '10px' : '11px',
      fontFamily: 'monospace',
      color: badgeColor,
      whiteSpace: 'nowrap' as const,
    },
    icon: {
      fontWeight: 'bold' as const,
    },
  };

  return (
    <span style={styles.badge} title={`License: ${badgeLabel}${redistributionAllowed ? ' (redistributable)' : ' (restricted)'}`}>
      <span style={styles.icon}>{badgeIcon}</span>
      <span>{badgeLabel}</span>
    </span>
  );
};

// =============================================================================
// Main Component
// =============================================================================

/**
 * License agreement component for contributor portal.
 */
export const ContributorLicenseAgreement: FunctionComponent<ContributorLicenseAgreementProps> = ({
  walletAddress,
  selectedLicenseType,
  redistributionAllowed,
  onAcceptanceChange,
  expanded = false,
}) => {
  const [isAccepted, setAccepted] = useState(false);
  const [showFullTerms, setShowFullTerms] = useState(expanded);
  const [previousAcceptance, setPreviousAcceptance] = useState<LicenseAcceptance | null>(null);

  // Check for previous acceptance on mount/wallet change
  useEffect(() => {
    if (walletAddress) {
      const record = getAcceptanceRecord(walletAddress);
      setPreviousAcceptance(record);
      // Auto-accept if previously accepted same license type
      if (record?.licenseType === selectedLicenseType && record?.termsVersion === '1.0') {
        setAccepted(true);
        onAcceptanceChange(true);
      }
    } else {
      setAccepted(false);
      setPreviousAcceptance(null);
    }
  }, [walletAddress, selectedLicenseType, onAcceptanceChange]);

  const handleAcceptanceChange = useCallback((e: Event) => {
    const checked = (e.target as HTMLInputElement).checked;
    setAccepted(checked);
    onAcceptanceChange(checked);

    if (checked && walletAddress) {
      // Store acceptance in localStorage
      storeAcceptance({
        address: walletAddress.toLowerCase(),
        licenseType: selectedLicenseType,
        acceptedAt: Date.now(),
        termsVersion: '1.0',
      });
    }
  }, [walletAddress, selectedLicenseType, onAcceptanceChange]);

  const isPublicDomainLicense = selectedLicenseType === 'cc0' || selectedLicenseType === 'public_domain';
  const needsLicenseAgreement = isPublicDomainLicense || redistributionAllowed;

  // Don't show agreement for restrictive licenses
  if (!needsLicenseAgreement) {
    return (
      <div style={styles.container}>
        <div style={styles.restrictedNotice}>
          <span style={styles.warningIcon}>[!]</span>
          <div style={styles.restrictedText}>
            <div style={styles.restrictedTitle}>License Restrictions Apply</div>
            <div style={styles.restrictedDesc}>
              The selected license ({selectedLicenseType}) may not permit redistribution.
              P2P distribution requires a license that allows redistribution.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      {/* Header with badge */}
      <div style={styles.header}>
        <div style={styles.headerTitle}>
          <span style={styles.headerIcon}>[i]</span>
          <span>Contributor License Agreement</span>
        </div>
        <LicenseBadge
          licenseType={selectedLicenseType}
          redistributionAllowed={redistributionAllowed}
          size="small"
        />
      </div>

      {/* Terms summary */}
      <div style={styles.termsSummary}>
        {isPublicDomainLicense ? CC0_SUMMARY : `${selectedLicenseType.toUpperCase()}: Redistribution permitted`}
      </div>

      {/* Expandable full terms */}
      {isPublicDomainLicense && (
        <>
          <button
            type="button"
            style={styles.expandButton}
            onClick={() => setShowFullTerms(!showFullTerms)}
          >
            {showFullTerms ? '[-] Hide full terms' : '[+] Show full terms'}
          </button>

          {showFullTerms && (
            <div style={styles.termsBox}>
              {CC0_TERMS.split('\n\n').map((paragraph, i) => (
                <p key={i} style={styles.termsParagraph}>{paragraph}</p>
              ))}
              <a
                href="https://creativecommons.org/publicdomain/zero/1.0/"
                target="_blank"
                rel="noopener noreferrer"
                style={styles.termsLink}
              >
                {'[>]'} View CC0 1.0 Legal Code
              </a>
            </div>
          )}
        </>
      )}

      {/* Acceptance checkbox */}
      <div style={styles.acceptanceRow}>
        <label style={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={isAccepted}
            onChange={handleAcceptanceChange}
            disabled={!walletAddress}
            style={styles.checkbox}
          />
          <span style={styles.checkboxText}>
            {isPublicDomainLicense
              ? 'I agree to dedicate my contribution to the public domain under CC0 1.0'
              : 'I confirm I have the right to redistribute this data under the selected license'}
          </span>
        </label>
      </div>

      {/* Previous acceptance indicator */}
      {previousAcceptance && previousAcceptance.licenseType === selectedLicenseType && (
        <div style={styles.previousAcceptance}>
          <span style={styles.checkIcon}>[+]</span>
          <span>
            Previously accepted on{' '}
            {new Date(previousAcceptance.acceptedAt).toLocaleDateString()}
          </span>
        </div>
      )}

      {/* Wallet warning */}
      {!walletAddress && (
        <div style={styles.walletWarning}>
          Connect your wallet to accept the license agreement.
        </div>
      )}
    </div>
  );
};

// =============================================================================
// Styles
// =============================================================================

const styles: Record<string, h.JSX.CSSProperties> = {
  container: {
    fontFamily: 'monospace',
    fontSize: '12px',
    padding: '12px',
    border: '1px solid #333',
    borderRadius: '4px',
    backgroundColor: '#1a1a1a',
    color: '#e0e0e0',
    marginTop: '12px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '12px',
  },
  headerTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontWeight: 'bold',
  },
  headerIcon: {
    color: '#4fc3f7',
  },
  termsSummary: {
    color: '#888',
    fontSize: '11px',
    marginBottom: '12px',
    paddingLeft: '4px',
  },
  expandButton: {
    fontFamily: 'monospace',
    fontSize: '11px',
    background: 'none',
    border: 'none',
    color: '#4fc3f7',
    cursor: 'pointer',
    padding: '4px 0',
    marginBottom: '8px',
  },
  termsBox: {
    backgroundColor: '#252525',
    border: '1px solid #333',
    borderRadius: '4px',
    padding: '12px',
    marginBottom: '12px',
    maxHeight: '200px',
    overflowY: 'auto' as const,
  },
  termsParagraph: {
    margin: '0 0 12px 0',
    lineHeight: '1.5',
    color: '#ccc',
    fontSize: '11px',
  },
  termsLink: {
    color: '#4fc3f7',
    textDecoration: 'none',
    fontSize: '11px',
    display: 'inline-block',
    marginTop: '8px',
  },
  acceptanceRow: {
    marginTop: '12px',
    paddingTop: '12px',
    borderTop: '1px solid #333',
  },
  checkboxLabel: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '8px',
    cursor: 'pointer',
  },
  checkbox: {
    marginTop: '2px',
    accentColor: '#00ff41',
  },
  checkboxText: {
    color: '#e0e0e0',
    fontSize: '12px',
    lineHeight: '1.4',
  },
  previousAcceptance: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginTop: '8px',
    fontSize: '11px',
    color: '#00ff41',
  },
  checkIcon: {
    fontWeight: 'bold',
  },
  walletWarning: {
    marginTop: '8px',
    fontSize: '11px',
    color: '#ffa726',
  },
  restrictedNotice: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    padding: '8px',
    backgroundColor: 'rgba(255, 167, 38, 0.1)',
    borderRadius: '4px',
  },
  warningIcon: {
    color: '#ffa726',
    fontWeight: 'bold',
    flexShrink: 0,
  },
  restrictedText: {
    flex: 1,
  },
  restrictedTitle: {
    color: '#ffa726',
    fontWeight: 'bold',
    marginBottom: '4px',
  },
  restrictedDesc: {
    color: '#888',
    fontSize: '11px',
    lineHeight: '1.4',
  },
};

export default ContributorLicenseAgreement;
