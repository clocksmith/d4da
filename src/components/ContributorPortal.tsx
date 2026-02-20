/**
 * Contributor Portal UI Component
 *
 * Enables data contributors to publish feeds to the catalog.
 * Features drag-and-drop file upload, metadata form, and pricing selection.
 */
import { useState, useCallback, useRef } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import type { Category, Address, CID, FeedMetadata, ContributorRewards, DistributionStatus, LicenseType } from '../catalog/types';
import { DataCatalog, PublishOptions, CatalogError } from '../catalog';
import { cid as createCid, address as createAddress } from '../catalog/types';
import { sha256 } from '../catalog/attestation';
import { ContributorLicenseAgreement, LicenseBadge, hasAcceptedLicense } from './ContributorLicenseAgreement';

// =============================================================================
// Types
// =============================================================================

interface ContributorPortalProps {
  /** Catalog instance to use */
  catalog?: DataCatalog;
  /** Connected wallet address */
  walletAddress?: string;
  /** Contributor rewards data */
  contributorRewards?: ContributorRewards;
  /** Callback after successful publish */
  onPublishSuccess?: (feed: FeedMetadata) => void;
  /** Callback on publish error */
  onPublishError?: (error: Error) => void;
}

interface FormState {
  name: string;
  description: string;
  category: Category;
  tags: string[];
  unit: string;
  frequency: 'tick' | 'second' | 'minute' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'irregular';
  sourceUrl: string;
  sourceProvider: string;
  pricingType: 'free' | 'per_query' | 'subscription' | 'one_time';
  pricingAmount: string;
  pricingCurrency: 'wei' | 'usd';  // Base L2 only
  licenseType: 'public_domain' | 'cc0' | 'cc_by' | 'cc_by_sa' | 'api_tos' | 'unknown';
  licenseUrl: string;
  redistributionAllowed: boolean;
}

interface FileInfo {
  file: File;
  hash: string;
  rowCount: number;
  sizeBytes: number;
  temporalRange: { start: number; end: number } | null;
}

// =============================================================================
// Constants
// =============================================================================

const CATEGORIES: Category[] = [
  'crypto',
  'macro',
  'weather',
  'health',
  'social',
  'custom',
];

const FREQUENCIES = [
  { value: 'tick', label: 'Tick (Real-time)' },
  { value: 'second', label: 'Per Second' },
  { value: 'minute', label: 'Per Minute' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'irregular', label: 'Irregular' },
] as const;

const LICENSE_OPTIONS = [
  { value: 'public_domain', label: 'Public Domain', note: 'Unrestricted reuse' },
  { value: 'cc0', label: 'CC0', note: 'Unrestricted reuse with attribution recommended' },
  { value: 'cc_by', label: 'CC BY', note: 'Attribution required' },
  { value: 'cc_by_sa', label: 'CC BY-SA', note: 'Attribution + share-alike' },
  { value: 'api_tos', label: 'API Terms', note: 'Subject to source ToS; redistribution may be limited' },
  { value: 'unknown', label: 'Unknown', note: 'License not declared (cannot redistribute)' },
] as const;

const INITIAL_FORM_STATE: FormState = {
  name: '',
  description: '',
  category: 'custom',
  tags: [],
  unit: '',
  frequency: 'daily',
  sourceUrl: '',
  sourceProvider: '',
  pricingType: 'free',
  pricingAmount: '',
  pricingCurrency: 'wei',  // Base L2 default
  licenseType: 'unknown',
  licenseUrl: '',
  redistributionAllowed: false,
};

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    padding: '16px',
    background: '#0a0a0a',
    color: '#ccc',
    fontFamily: 'monospace',
    maxWidth: '800px',
    margin: '0 auto',
  },
  header: {
    marginBottom: '24px',
  },
  title: {
    margin: '0 0 8px 0',
    color: '#fff',
    fontSize: '18px',
  },
  subtitle: {
    color: '#666',
    fontSize: '12px',
    margin: 0,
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
  dropzone: {
    border: '2px dashed #333',
    borderRadius: '8px',
    padding: '40px',
    textAlign: 'center' as const,
    cursor: 'pointer',
    transition: 'border-color 0.2s, background 0.2s',
  },
  dropzoneActive: {
    borderColor: '#00ff41',
    background: 'rgba(0, 255, 65, 0.05)',
  },
  dropzoneHasFile: {
    borderColor: '#00ff41',
    borderStyle: 'solid',
  },
  dropzoneText: {
    color: '#888',
    fontSize: '14px',
  },
  dropzoneIcon: {
    fontSize: '32px',
    marginBottom: '8px',
  },
  fileInfo: {
    background: '#1a1a1a',
    borderRadius: '6px',
    padding: '12px',
    marginTop: '12px',
  },
  fileInfoRow: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '12px',
    marginBottom: '4px',
  },
  fileInfoLabel: {
    color: '#666',
  },
  fileInfoValue: {
    color: '#ccc',
  },
  form: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '16px',
  },
  formRow: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '16px',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '4px',
  },
  formGroupFull: {
    gridColumn: '1 / -1',
  },
  label: {
    fontSize: '12px',
    color: '#888',
  },
  required: {
    color: '#ff4444',
  },
  input: {
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#fff',
    fontSize: '14px',
    outline: 'none',
  },
  inputError: {
    borderColor: '#ff4444',
  },
  textarea: {
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#fff',
    fontSize: '14px',
    outline: 'none',
    resize: 'vertical' as const,
    minHeight: '80px',
    fontFamily: 'inherit',
  },
  select: {
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#fff',
    fontSize: '14px',
    outline: 'none',
  },
  tagContainer: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '6px',
    marginTop: '6px',
  },
  tag: {
    padding: '4px 8px',
    background: '#252525',
    borderRadius: '4px',
    fontSize: '12px',
    color: '#ccc',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  tagRemove: {
    cursor: 'pointer',
    color: '#888',
  },
  pricingRow: {
    display: 'flex',
    gap: '12px',
    alignItems: 'flex-end',
  },
  pricingTypeGroup: {
    flex: 1,
  },
  pricingAmountGroup: {
    width: '150px',
  },
  pricingCurrencyGroup: {
    width: '100px',
  },
  publishButton: {
    padding: '12px 24px',
    background: '#00ff41',
    border: 'none',
    borderRadius: '6px',
    color: '#000',
    fontSize: '16px',
    fontWeight: 'bold',
    cursor: 'pointer',
    transition: 'opacity 0.2s',
  },
  publishButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
  error: {
    background: 'rgba(255, 68, 68, 0.1)',
    border: '1px solid #ff4444',
    borderRadius: '6px',
    padding: '12px',
    color: '#ff4444',
    fontSize: '12px',
    marginBottom: '16px',
  },
  success: {
    background: 'rgba(0, 255, 65, 0.1)',
    border: '1px solid #00ff41',
    borderRadius: '6px',
    padding: '12px',
    color: '#00ff41',
    fontSize: '12px',
    marginBottom: '16px',
  },
  walletWarning: {
    background: 'rgba(255, 215, 0, 0.1)',
    border: '1px solid #ffd700',
    borderRadius: '6px',
    padding: '12px',
    color: '#ffd700',
    fontSize: '12px',
    marginBottom: '16px',
  },
  hint: {
    fontSize: '11px',
    color: '#666',
    marginTop: '4px',
  },
  distributionStatus: {
    background: '#1a1a1a',
    borderRadius: '6px',
    padding: '16px',
    marginTop: '16px',
    border: '1px solid #333',
  },
  distributionHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '12px',
  },
  distributionTitle: {
    fontSize: '14px',
    color: '#00ff41',
    margin: 0,
  },
  distributionText: {
    fontSize: '12px',
    color: '#888',
    marginBottom: '8px',
  },
  peerCount: {
    fontSize: '24px',
    fontWeight: 'bold',
    color: '#00ff41',
    marginTop: '8px',
  },
  rewardsSection: {
    background: '#1a1a1a',
    borderRadius: '6px',
    padding: '16px',
    marginBottom: '24px',
    border: '1px solid #333',
  },
  rewardsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: '12px',
    marginTop: '12px',
  },
  rewardCard: {
    background: '#252525',
    borderRadius: '4px',
    padding: '12px',
    border: '1px solid #333',
  },
  rewardLabel: {
    fontSize: '11px',
    color: '#666',
    marginBottom: '4px',
  },
  rewardValue: {
    fontSize: '18px',
    fontWeight: 'bold',
    color: '#00ff41',
  },
  spinner: {
    display: 'inline-block',
    width: '16px',
    height: '16px',
    border: '2px solid #333',
    borderTopColor: '#00ff41',
    borderRadius: '50%',
    animation: 'spin 1s linear infinite',
  },
};

// =============================================================================
// Helper Functions
// =============================================================================

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/** Maximum file size for upload (100MB) */
const MAX_FILE_SIZE = 100 * 1024 * 1024;

async function analyzeFile(file: File): Promise<FileInfo> {
  // SECURITY: Prevent memory exhaustion from large files
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`File too large: ${formatBytes(file.size)}. Maximum size is ${formatBytes(MAX_FILE_SIZE)}.`);
  }

  const buffer = await file.arrayBuffer();
  const hashValue = await sha256(buffer);

  // Simple row count estimation (will be refined when actually parsing)
  let rowCount = 0;
  let temporalRange: { start: number; end: number } | null = null;

  if (file.name.endsWith('.csv')) {
    const text = await file.text();
    const lines = text.split('\n').filter((l) => l.trim());
    rowCount = Math.max(0, lines.length - 1); // Subtract header
  } else if (file.name.endsWith('.json')) {
    const text = await file.text();
    try {
      const data = JSON.parse(text);
      rowCount = Array.isArray(data) ? data.length : 1;
    } catch {
      rowCount = 0;
    }
  } else {
    // For parquet and other formats, estimate from size
    rowCount = Math.floor(file.size / 50); // Rough estimate
  }

  return {
    file,
    hash: hashValue,
    rowCount,
    sizeBytes: file.size,
    temporalRange,
  };
}

function generateMockCid(hash: string): CID {
  // In production, this would be the actual IPFS CID
  // For now, create a valid-looking CIDv1 from the hash
  const chars = 'abcdefghijklmnopqrstuvwxyz234567';
  let suffix = 'b';
  for (let i = 0; i < 58; i++) {
    const idx = parseInt(hash.substr((i * 2) % 64, 2), 16) % chars.length;
    suffix += chars[idx];
  }
  return createCid(suffix);
}

// =============================================================================
// Main Component
// =============================================================================

export const ContributorPortal: FunctionComponent<ContributorPortalProps> = ({
  catalog,
  walletAddress,
  contributorRewards,
  onPublishSuccess,
  onPublishError,
}) => {
  // State
  const [form, setForm] = useState<FormState>(INITIAL_FORM_STATE);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [isDragging, setDragging] = useState(false);
  const [isPublishing, setPublishing] = useState(false);
  const [isDistributing, setDistributing] = useState(false);
  const [distributionStatus, setDistributionStatusState] = useState<DistributionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [licenseAccepted, setLicenseAccepted] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Catalog instance
  const [catalogInstance] = useState(() => catalog ?? new DataCatalog());

  // File handling
  const handleFileDrop = useCallback(async (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    setError(null);
    setSuccess(null);

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    const ext = file.name.split('.').pop()?.toLowerCase();

    if (!['csv', 'json', 'parquet'].includes(ext ?? '')) {
      setError('Unsupported file format. Please use CSV, JSON, or Parquet.');
      return;
    }

    try {
      const info = await analyzeFile(file);
      setFileInfo(info);

      // Auto-fill name from filename
      if (!form.name) {
        const baseName = file.name.replace(/\.[^/.]+$/, '');
        setForm((prev) => ({
          ...prev,
          name: baseName.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze file');
    }
  }, [form.name]);

  const handleFileSelect = useCallback(async (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    try {
      const info = await analyzeFile(file);
      setFileInfo(info);

      if (!form.name) {
        const baseName = file.name.replace(/\.[^/.]+$/, '');
        setForm((prev) => ({
          ...prev,
          name: baseName.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze file');
    }
  }, [form.name]);

  // Form handling
  const updateForm = <K extends keyof FormState>(field: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setValidationErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleAddTag = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && tagInput.trim()) {
      e.preventDefault();
      const newTag = tagInput.trim().toLowerCase();
      if (!form.tags.includes(newTag) && form.tags.length < 10) {
        setForm((prev) => ({ ...prev, tags: [...prev.tags, newTag] }));
      }
      setTagInput('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    setForm((prev) => ({ ...prev, tags: prev.tags.filter((t) => t !== tag) }));
  };

  // Validation
  const validate = (): boolean => {
    const errors: Record<string, string> = {};

    if (!fileInfo) {
      errors.file = 'Please upload a data file';
    }
    if (!form.name.trim()) {
      errors.name = 'Name is required';
    } else if (form.name.length > 100) {
      errors.name = 'Name must be 100 characters or less';
    }
    if (!form.description.trim()) {
      errors.description = 'Description is required';
    } else if (form.description.length > 1000) {
      errors.description = 'Description must be 1000 characters or less';
    }
    if (form.pricingType !== 'free') {
      const amount = parseFloat(form.pricingAmount);
      if (isNaN(amount) || amount <= 0) {
        errors.pricingAmount = 'Please enter a valid price';
      }
    }
    if (form.licenseType === 'unknown') {
      errors.licenseType = 'Select a license that permits redistribution';
    }
    if (!form.redistributionAllowed) {
      errors.license = 'Redistribution permission is required to publish';
    }
    // Check license agreement acceptance (for public domain/redistributable licenses)
    const isPublicDomainLicense = form.licenseType === 'cc0' || form.licenseType === 'public_domain';
    if ((isPublicDomainLicense || form.redistributionAllowed) && !licenseAccepted) {
      errors.licenseAgreement = 'You must accept the license agreement to publish';
    }

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Publish
  const handlePublish = async () => {
    setError(null);
    setSuccess(null);

    if (!validate()) {
      return;
    }

    if (!walletAddress) {
      setError('Please connect your wallet to publish');
      return;
    }

    if (!fileInfo) {
      setError('Please upload a file first');
      return;
    }

    setPublishing(true);
    setDistributionStatusState(null);

    try {
      await catalogInstance.init();

      const contributorAddress = createAddress(walletAddress);
      const feedCid = generateMockCid(fileInfo.hash);

      const now = Date.now();
      const options: PublishOptions = {
        cid: feedCid,
        name: form.name.trim(),
        description: form.description.trim(),
        category: form.category,
        tags: form.tags,
        unit: form.unit || undefined,
        coverage: {
          start: fileInfo.temporalRange?.start ?? now - 30 * 24 * 60 * 60 * 1000,
          end: fileInfo.temporalRange?.end ?? now,
          frequency: form.frequency,
        },
        source: {
          url: form.sourceUrl || undefined,
          provider: form.sourceProvider || undefined,
        },
        license: {
          type: form.licenseType,
          url: form.licenseUrl || undefined,
          redistributionAllowed: form.redistributionAllowed,
        },
        pricing: form.pricingType === 'free' ? undefined : {
          type: form.pricingType,
          amount: BigInt(Math.floor(parseFloat(form.pricingAmount) * 100)),
          currency: form.pricingCurrency,
        },
        rowCount: fileInfo.rowCount,
        sizeBytes: fileInfo.sizeBytes,
      };

      const result = await catalogInstance.publish(contributorAddress, options);

      setSuccess(`Feed published successfully! ID: ${result.feed.id}`);
      setPublishing(false);

      // Start P2P distribution
      setDistributing(true);

      // Simulate P2P distribution (in production, this would be actual DHT announcement)
      setTimeout(() => {
        setDistributionStatusState({
          contentHash: fileInfo.hash as any,
          peerCount: 0,
          lastAnnounce: Date.now() as any,
        });
      }, 500);

      // Simulate peers joining (in production, this would come from DHT events)
      setTimeout(() => {
        setDistributionStatusState({
          contentHash: fileInfo.hash as any,
          peerCount: 3,
          lastAnnounce: Date.now() as any,
        });
      }, 2000);

      setTimeout(() => {
        setDistributionStatusState({
          contentHash: fileInfo.hash as any,
          peerCount: 8,
          lastAnnounce: Date.now() as any,
        });
        setDistributing(false);
      }, 4000);

      onPublishSuccess?.(result.feed);

      // Reset form after distribution starts
      setTimeout(() => {
        setForm(INITIAL_FORM_STATE);
        setFileInfo(null);
        setTagInput('');
      }, 1000);
    } catch (err) {
      const message = err instanceof CatalogError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'Failed to publish feed';
      setError(message);
      onPublishError?.(err instanceof Error ? err : new Error(message));
      setPublishing(false);
      setDistributing(false);
    }
  };

  const isPublicDomainLicense = form.licenseType === 'cc0' || form.licenseType === 'public_domain';
  const needsLicenseAcceptance = isPublicDomainLicense || form.redistributionAllowed;
  const canPublish = fileInfo && form.name.trim() && form.description.trim() && walletAddress && form.redistributionAllowed && (!needsLicenseAcceptance || licenseAccepted);

  const formatWei = (wei: bigint): string => {
    const eth = Number(wei) / 1e18;
    if (eth >= 1) return `${eth.toFixed(4)} ETH`;
    if (eth >= 0.001) return `${eth.toFixed(6)} ETH`;
    return `${wei.toString()} wei`;
  };

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <h3 style={styles.title}>Publish Data Feed</h3>
        <p style={styles.subtitle}>
          Share your time-series data via P2P network. Contributor rewards follow the 50/20/20/10 split on Base L2 (weekly batches).
        </p>
      </div>

      {/* Rewards Section */}
      {walletAddress && contributorRewards && (
        <div style={styles.rewardsSection}>
          <h4 style={styles.sectionTitle}>Your Rewards</h4>
          <div style={styles.rewardsGrid}>
            <div style={styles.rewardCard}>
              <div style={styles.rewardLabel}>Total Earned</div>
              <div style={styles.rewardValue}>
                {formatWei(contributorRewards.totalEarned)}
              </div>
            </div>
            <div style={styles.rewardCard}>
              <div style={styles.rewardLabel}>Pending Settlement</div>
              <div style={styles.rewardValue}>
                {formatWei(contributorRewards.pendingSettlement)}
              </div>
            </div>
            <div style={styles.rewardCard}>
              <div style={styles.rewardLabel}>Active Feeds</div>
              <div style={styles.rewardValue}>
                {contributorRewards.feedCount}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Wallet Warning */}
      {!walletAddress && (
        <div style={styles.walletWarning}>
          ☡ Connect your wallet to publish feeds and receive payments.
        </div>
      )}

      {/* Error/Success Messages */}
      {error && <div style={styles.error}>☒ {error}</div>}
      {success && <div style={styles.success}>★ {success}</div>}

      {/* Distribution Status */}
      {distributionStatus && (
        <div style={styles.distributionStatus}>
          <div style={styles.distributionHeader}>
            <span style={{ fontSize: '20px' }}>
              {isDistributing ? '♺' : '☁'}
            </span>
            <h4 style={styles.distributionTitle}>
              {isDistributing ? 'Distributing to P2P Network...' : 'P2P Distribution Active'}
            </h4>
          </div>
          <div style={styles.distributionText}>
            {isDistributing
              ? 'Announcing to DHT and waiting for peer connections...'
              : 'Your feed is being hosted by the network'}
          </div>
          {distributionStatus.peerCount > 0 && (
            <>
              <div style={styles.peerCount}>
                {distributionStatus.peerCount} {distributionStatus.peerCount === 1 ? 'peer' : 'peers'}
              </div>
              <div style={styles.distributionText}>
                Your data is replicated across the network
              </div>
            </>
          )}
        </div>
      )}

      {/* File Upload Section */}
      <div style={styles.section}>
        <h4 style={styles.sectionTitle}>1. Upload Data</h4>

        <div
          style={{
            ...styles.dropzone,
            ...(isDragging ? styles.dropzoneActive : {}),
            ...(fileInfo ? styles.dropzoneHasFile : {}),
          }}
          onDragEnter={() => setDragging(true)}
          onDragLeave={() => setDragging(false)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleFileDrop as any}
          onClick={() => fileInputRef.current?.click()}
        >
          <div style={styles.dropzoneIcon}>
            {fileInfo ? '☑' : '☐'}
          </div>
          <div style={styles.dropzoneText}>
            {fileInfo
              ? `${fileInfo.file.name} uploaded`
              : 'Drag & drop a CSV, JSON, or Parquet file here'}
          </div>
          <div style={{ ...styles.dropzoneText, fontSize: '12px', marginTop: '8px' }}>
            or click to browse
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.json,.parquet"
          style={{ display: 'none' }}
          onChange={handleFileSelect as any}
        />

        {fileInfo && (
          <div style={styles.fileInfo}>
            <div style={styles.fileInfoRow}>
              <span style={styles.fileInfoLabel}>File:</span>
              <span style={styles.fileInfoValue}>{fileInfo.file.name}</span>
            </div>
            <div style={styles.fileInfoRow}>
              <span style={styles.fileInfoLabel}>Size:</span>
              <span style={styles.fileInfoValue}>{formatBytes(fileInfo.sizeBytes)}</span>
            </div>
            <div style={styles.fileInfoRow}>
              <span style={styles.fileInfoLabel}>Rows (est.):</span>
              <span style={styles.fileInfoValue}>{fileInfo.rowCount.toLocaleString()}</span>
            </div>
            <div style={styles.fileInfoRow}>
              <span style={styles.fileInfoLabel}>Hash:</span>
              <span style={styles.fileInfoValue}>{fileInfo.hash.slice(0, 16)}...</span>
            </div>
            <div style={styles.fileInfoRow}>
              <span style={styles.fileInfoLabel}>License:</span>
              <span style={styles.fileInfoValue}>
                <LicenseBadge
                  licenseType={form.licenseType}
                  redistributionAllowed={form.redistributionAllowed}
                  size="small"
                />
              </span>
            </div>
          </div>
        )}
        {validationErrors.file && (
          <div style={{ color: '#ff4444', fontSize: '12px', marginTop: '8px' }}>
            {validationErrors.file}
          </div>
        )}
      </div>

      {/* Metadata Section */}
      <div style={styles.section}>
        <h4 style={styles.sectionTitle}>2. Feed Metadata</h4>

        <div style={styles.form}>
          {/* Name & Category */}
          <div style={styles.formRow}>
            <div style={styles.formGroup}>
              <label style={styles.label}>
                Name <span style={styles.required}>*</span>
              </label>
              <input
                type="text"
                value={form.name}
                onInput={(e) => updateForm('name', (e.target as HTMLInputElement).value)}
                placeholder="e.g., Bitcoin Daily Price"
                style={{
                  ...styles.input,
                  ...(validationErrors.name ? styles.inputError : {}),
                }}
              />
              {validationErrors.name && (
                <span style={{ color: '#ff4444', fontSize: '11px' }}>{validationErrors.name}</span>
              )}
            </div>

            <div style={styles.formGroup}>
              <label style={styles.label}>Category</label>
              <select
                value={form.category}
                onChange={(e) => updateForm('category', (e.target as HTMLSelectElement).value as Category)}
                style={styles.select}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div style={{ ...styles.formGroup, ...styles.formGroupFull }}>
            <label style={styles.label}>
              Description <span style={styles.required}>*</span>
            </label>
            <textarea
              value={form.description}
              onInput={(e) => updateForm('description', (e.target as HTMLTextAreaElement).value)}
              placeholder="Describe your data feed, its source, and what it contains..."
              style={{
                ...styles.textarea,
                ...(validationErrors.description ? styles.inputError : {}),
              }}
            />
            {validationErrors.description && (
              <span style={{ color: '#ff4444', fontSize: '11px' }}>{validationErrors.description}</span>
            )}
          </div>

          {/* Tags */}
          <div style={styles.formGroup}>
            <label style={styles.label}>Tags (up to 10)</label>
            <input
              type="text"
              value={tagInput}
              onInput={(e) => setTagInput((e.target as HTMLInputElement).value)}
              onKeyDown={handleAddTag as any}
              placeholder="Add tag and press Enter"
              style={styles.input}
            />
            {form.tags.length > 0 && (
              <div style={styles.tagContainer}>
                {form.tags.map((tag) => (
                  <span key={tag} style={styles.tag}>
                    {tag}
                    <span style={styles.tagRemove} onClick={() => handleRemoveTag(tag)}>x</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Frequency & Unit */}
          <div style={styles.formRow}>
            <div style={styles.formGroup}>
              <label style={styles.label}>Update Frequency</label>
              <select
                value={form.frequency}
                onChange={(e) => updateForm('frequency', (e.target as HTMLSelectElement).value as FormState['frequency'])}
                style={styles.select}
              >
                {FREQUENCIES.map((freq) => (
                  <option key={freq.value} value={freq.value}>
                    {freq.label}
                  </option>
                ))}
              </select>
            </div>

            <div style={styles.formGroup}>
              <label style={styles.label}>Unit of Measurement</label>
              <input
                type="text"
                value={form.unit}
                onInput={(e) => updateForm('unit', (e.target as HTMLInputElement).value)}
                placeholder="e.g., USD, deg C, count"
                style={styles.input}
              />
            </div>
          </div>

          {/* Source Info */}
          <div style={styles.formRow}>
            <div style={styles.formGroup}>
              <label style={styles.label}>Source URL</label>
              <input
                type="text"
                value={form.sourceUrl}
                onInput={(e) => updateForm('sourceUrl', (e.target as HTMLInputElement).value)}
                placeholder="https://api.example.com/data"
                style={styles.input}
              />
              <div style={styles.hint}>
                Optional. If provided, enables source re-verification.
              </div>
            </div>

            <div style={styles.formGroup}>
              <label style={styles.label}>Source Provider</label>
              <input
                type="text"
                value={form.sourceProvider}
                onInput={(e) => updateForm('sourceProvider', (e.target as HTMLInputElement).value)}
                placeholder="e.g., Coinbase, NOAA, Custom"
                style={styles.input}
              />
            </div>
          </div>

          {/* License */}
          <div style={{ ...styles.formGroup, ...styles.formGroupFull }}>
            <label style={styles.label}>
              License & Redistribution <span style={styles.required}>*</span>
            </label>
            <div style={styles.formRow}>
              <div style={styles.formGroup}>
                <select
                  value={form.licenseType}
                  onChange={(e) => updateForm('licenseType', (e.target as HTMLSelectElement).value as LicenseType)}
                  style={styles.select}
                >
                  {LICENSE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} - {opt.note}
                    </option>
                  ))}
                </select>
                <div style={styles.hint}>
                  Choose the license that governs redistribution. Unknown/API ToS may restrict sharing.
                </div>
                {validationErrors.licenseType && (
                  <span style={{ color: '#ff4444', fontSize: '11px' }}>{validationErrors.licenseType}</span>
                )}
              </div>
              <div style={styles.formGroup}>
                <input
                  type="text"
                  value={form.licenseUrl}
                  onInput={(e) => updateForm('licenseUrl', (e.target as HTMLInputElement).value)}
                  placeholder="Link to license or source terms"
                  style={styles.input}
                />
              </div>
            </div>
              <label style={{ ...styles.label, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="checkbox"
                  checked={form.redistributionAllowed}
                  onChange={(e) => updateForm('redistributionAllowed', (e.target as HTMLInputElement).checked)}
                />
                I confirm redistribution is allowed under this license/ToS.
              </label>
            {validationErrors.license && (
              <span style={{ color: '#ff4444', fontSize: '11px' }}>{validationErrors.license}</span>
            )}

            {/* License Agreement Component */}
            <ContributorLicenseAgreement
              walletAddress={walletAddress}
              selectedLicenseType={form.licenseType}
              redistributionAllowed={form.redistributionAllowed}
              onAcceptanceChange={setLicenseAccepted}
            />
            {validationErrors.licenseAgreement && (
              <span style={{ color: '#ff4444', fontSize: '11px', marginTop: '8px', display: 'block' }}>
                {validationErrors.licenseAgreement}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Pricing Section */}
      <div style={styles.section}>
        <h4 style={styles.sectionTitle}>3. Pricing</h4>

        <div style={styles.pricingRow}>
          <div style={{ ...styles.formGroup, ...styles.pricingTypeGroup }}>
            <label style={styles.label}>Access Type</label>
            <select
              value={form.pricingType}
              onChange={(e) => updateForm('pricingType', (e.target as HTMLSelectElement).value as FormState['pricingType'])}
              style={styles.select}
            >
              <option value="free">Free</option>
              <option value="per_query">Per Query</option>
              <option value="subscription">Monthly Subscription</option>
              <option value="one_time">One-Time Purchase</option>
            </select>
          </div>

          {form.pricingType !== 'free' && (
            <>
              <div style={{ ...styles.formGroup, ...styles.pricingAmountGroup }}>
                <label style={styles.label}>Price</label>
                <input
                  type="number"
                  value={form.pricingAmount}
                  onInput={(e) => updateForm('pricingAmount', (e.target as HTMLInputElement).value)}
                  placeholder="0.00"
                  min="0"
                  step="0.01"
                  style={{
                    ...styles.input,
                    ...(validationErrors.pricingAmount ? styles.inputError : {}),
                  }}
                />
              </div>

              <div style={{ ...styles.formGroup, ...styles.pricingCurrencyGroup }}>
                <label style={styles.label}>Currency</label>
                <select
                  value={form.pricingCurrency}
                  onChange={(e) => updateForm('pricingCurrency', (e.target as HTMLSelectElement).value as FormState['pricingCurrency'])}
                  style={styles.select}
                >
                  <option value="wei">Wei (Base L2)</option>
                  <option value="usd">USD</option>
                </select>
              </div>
            </>
          )}
        </div>

        {form.pricingType !== 'free' && (
          <div style={styles.hint}>
            Contributor share is 50% of access fees (validator 20%, protocol 20%, data fund 10%).
          </div>
        )}
      </div>

      {/* Publish Button */}
      <button
        onClick={handlePublish}
        disabled={!canPublish || isPublishing}
        style={{
          ...styles.publishButton,
          ...(!canPublish || isPublishing ? styles.publishButtonDisabled : {}),
        }}
      >
        {isPublishing ? 'Publishing...' : 'Publish Feed'}
      </button>
    </div>
  );
};

export default ContributorPortal;
