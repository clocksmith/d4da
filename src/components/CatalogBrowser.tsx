/**
 * Catalog Browser UI Component
 *
 * Enables data discovery through search, filtering, and browsing of the feed catalog.
 * Displays feed cards with metadata preview and verification status.
 */
import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import type { FeedMetadata, Category, VerificationLevel, CatalogSearchOptions } from '../catalog/types';
import { DataCatalog } from '../catalog';
import VerificationBadge from './VerificationBadge';

// Debounce delay for search (ms)
const SEARCH_DEBOUNCE_MS = 300;

// =============================================================================
// Types
// =============================================================================

interface CatalogBrowserProps {
  /** Catalog instance to use (defaults to singleton) */
  catalog?: DataCatalog;
  /** Callback when a feed is selected */
  onFeedSelect?: (feed: FeedMetadata) => void;
  /** Initial search query */
  initialQuery?: string;
  /** Maximum feeds to display per page */
  pageSize?: number;
}

interface FilterState {
  category: Category | '';
  tags: string[];
  minVerification: VerificationLevel | '';
  priceType: 'all' | 'free' | 'paid';
  redistributionOnly: boolean;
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

const VERIFICATION_LEVELS: VerificationLevel[] = [
  'unverified',
  'source_verified',
  'community_confirmed',
  'stake_backed',
];

const VERIFICATION_BADGES: Record<VerificationLevel, string> = {
  unverified: '○',
  source_verified: '◐',
  community_confirmed: '◑',
  stake_backed: '●',
};

const VERIFICATION_LABELS: Record<VerificationLevel, string> = {
  unverified: 'Unverified',
  source_verified: 'Source Verified',
  community_confirmed: 'Community Confirmed',
  stake_backed: 'Stake Backed',
};

const LICENSE_LABELS: Record<string, string> = {
  public_domain: 'Public Domain',
  cc0: 'CC0',
  cc_by: 'CC BY',
  cc_by_sa: 'CC BY-SA',
  api_tos: 'API ToS',
  unknown: 'Unknown',
};

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    padding: '16px',
    background: 'var(--d4-bg-base)',
    color: 'var(--d4-text-secondary)',
    fontFamily: 'monospace',
    minHeight: '400px',
  },
  header: {
    marginBottom: '16px',
  },
  title: {
    margin: '0 0 8px 0',
    color: 'var(--d4-text-primary)',
    fontSize: '18px',
  },
  searchRow: {
    display: 'flex',
    gap: '8px',
    marginBottom: '12px',
  },
  searchInput: {
    flex: 1,
    padding: '8px 12px',
    background: 'var(--d4-bg-elevated)',
    border: '1px solid var(--d4-border-default)',
    borderRadius: '4px',
    color: 'var(--d4-text-primary)',
    fontSize: '14px',
    outline: 'none',
  },
  searchButton: {
    padding: '8px 16px',
    background: 'var(--d4-paint-hex-00ff41)',
    border: 'none',
    borderRadius: '4px',
    color: 'var(--d4-paint-hex-000)',
    fontSize: '14px',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  filtersRow: {
    display: 'flex',
    gap: '12px',
    marginBottom: '16px',
    flexWrap: 'wrap' as const,
  },
  filterGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  filterLabel: {
    fontSize: '12px',
    color: 'var(--d4-text-muted)',
  },
  filterSelect: {
    padding: '4px 8px',
    background: 'var(--d4-bg-elevated)',
    border: '1px solid var(--d4-border-default)',
    borderRadius: '4px',
    color: 'var(--d4-text-secondary)',
    fontSize: '12px',
  },
  tagInput: {
    padding: '4px 8px',
    background: 'var(--d4-bg-elevated)',
    border: '1px solid var(--d4-border-default)',
    borderRadius: '4px',
    color: 'var(--d4-text-secondary)',
    fontSize: '12px',
    width: '120px',
  },
  resultsInfo: {
    fontSize: '12px',
    color: 'var(--d4-text-dim)',
    marginBottom: '12px',
  },
  feedGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
    gap: '12px',
  },
  feedCard: {
    background: 'var(--d4-bg-elevated)',
    border: '1px solid var(--d4-border-default)',
    borderRadius: '6px',
    padding: '12px',
    cursor: 'pointer',
    transition: 'border-color 0.2s, transform 0.1s',
  },
  feedCardHover: {
    borderColor: 'var(--d4-paint-hex-00ff41)',
    transform: 'translateY(-2px)',
  },
  feedHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '8px',
  },
  feedName: {
    margin: 0,
    fontSize: '14px',
    color: 'var(--d4-text-primary)',
    fontWeight: 'bold',
  },
  feedBadge: {
    fontSize: '14px',
    cursor: 'help',
  },
  feedDescription: {
    fontSize: '12px',
    color: 'var(--d4-text-muted)',
    marginBottom: '8px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical' as const,
  },
  feedMeta: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '8px',
    fontSize: '11px',
    color: 'var(--d4-text-dim)',
  },
  feedMetaItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  licenseBadge: {
    padding: '4px 6px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 'bold',
  },
  feedTags: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '4px',
    marginTop: '8px',
  },
  feedTag: {
    padding: '2px 6px',
    background: 'var(--d4-bg-hover)',
    borderRadius: '3px',
    fontSize: '10px',
    color: 'var(--d4-paint-hex-999)',
  },
  feedPrice: {
    marginTop: '8px',
    fontSize: '12px',
    fontWeight: 'bold',
  },
  freePrice: {
    color: 'var(--d4-paint-hex-00ff41)',
  },
  paidPrice: {
    color: 'var(--d4-color-gold)',
  },
  pagination: {
    display: 'flex',
    justifyContent: 'center',
    gap: '8px',
    marginTop: '16px',
  },
  pageButton: {
    padding: '6px 12px',
    background: 'var(--d4-bg-elevated)',
    border: '1px solid var(--d4-border-default)',
    borderRadius: '4px',
    color: 'var(--d4-text-secondary)',
    cursor: 'pointer',
    fontSize: '12px',
  },
  pageButtonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
  emptyState: {
    textAlign: 'center' as const,
    padding: '40px',
    color: 'var(--d4-text-dim)',
  },
  loading: {
    textAlign: 'center' as const,
    padding: '40px',
    color: 'var(--d4-text-muted)',
  },
};

// =============================================================================
// Helper Components
// =============================================================================

interface FeedCardProps {
  feed: FeedMetadata;
  onClick: () => void;
}

const FeedCard: FunctionComponent<FeedCardProps> = ({ feed, onClick }) => {
  const [isHovered, setHovered] = useState(false);

  const formatDate = (ts: number) => {
    return new Date(ts).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const formatPrice = () => {
    if (feed.pricing.type === 'free') {
      return <span style={{ ...styles.feedPrice, ...styles.freePrice }}>Free</span>;
    }
    const amount = feed.pricing.amount?.toString() ?? '0';
    const currency = feed.pricing.currency ?? 'wei';
    return (
      <span style={{ ...styles.feedPrice, ...styles.paidPrice }}>
        {amount} {currency}
        {feed.pricing.type === 'subscription' && '/mo'}
        {feed.pricing.type === 'per_query' && '/query'}
      </span>
    );
  };

  const renderLicense = () => {
    const type = feed.license?.type ?? 'unknown';
    const label = LICENSE_LABELS[type] ?? 'Unknown';
    const allowed = feed.license?.redistributionAllowed === true;
    return (
      <div style={styles.feedMeta}>
        <span
          style={{
            ...styles.licenseBadge,
            background: allowed ? 'var(--d4-paint-hex-0f2f0f)' : 'var(--d4-paint-hex-2f0f0f)',
            color: allowed ? 'var(--d4-paint-hex-00ff41)' : 'var(--d4-paint-hex-ff6666)',
          }}
          title={feed.license?.url ?? 'License information'}
        >
          {label} | {allowed ? 'Redistribution OK' : 'Redistribution Blocked'}
        </span>
      </div>
    );
  };

  return (
    <div
      style={{
        ...styles.feedCard,
        ...(isHovered ? styles.feedCardHover : {}),
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
    >
      <div style={styles.feedHeader}>
        <h4 style={styles.feedName}>{feed.name}</h4>
        {feed.license && (
          <VerificationBadge
            level={feed.verification.level}
            sourceVerified={feed.verification.sourceVerified}
            communityAttestations={feed.verification.communityAttestations}
            stakeAmount={feed.verification.stakeAmount}
            attesters={feed.verification.attesters}
            lastVerifiedAt={feed.verification.lastVerifiedAt}
            distribution={feed.distribution}
            license={feed.license}
            size="small"
            showTooltip
          />
        )}
      </div>

      <p style={styles.feedDescription}>{feed.description}</p>

      <div style={styles.feedMeta}>
        <span style={styles.feedMetaItem}>
          <span>☗</span> {feed.category}
        </span>
        {feed.source?.provider && (
          <span style={styles.feedMetaItem}>
            <span>⚲</span> {feed.source.provider}
          </span>
        )}
        <span style={styles.feedMetaItem}>
          <span>☰</span> {feed.stats.rowCount.toLocaleString()} rows
        </span>
        <span style={styles.feedMetaItem}>
          <span>♺</span> {feed.coverage.frequency}
        </span>
      </div>

      <div style={styles.feedMeta}>
        <span style={styles.feedMetaItem}>
          {formatDate(feed.coverage.start as number)} - {formatDate(feed.coverage.end as number)}
        </span>
      </div>

      {renderLicense()}

      {feed.tags.length > 0 && (
        <div style={styles.feedTags}>
          {feed.tags.slice(0, 5).map((tag) => (
            <span key={tag} style={styles.feedTag}>
              {tag}
            </span>
          ))}
          {feed.tags.length > 5 && (
            <span style={styles.feedTag}>+{feed.tags.length - 5}</span>
          )}
        </div>
      )}

      {formatPrice()}
    </div>
  );
};

// =============================================================================
// Main Component
// =============================================================================

export const CatalogBrowser: FunctionComponent<CatalogBrowserProps> = ({
  catalog,
  onFeedSelect,
  initialQuery = '',
  pageSize = 12,
}) => {
  // State
  const [feeds, setFeeds] = useState<FeedMetadata[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(0);
  const [executionTime, setExecutionTime] = useState(0);
  const [filters, setFilters] = useState<FilterState>({
    category: '',
    tags: [],
    minVerification: '',
    priceType: 'all',
    redistributionOnly: false,
  });
  const [tagInput, setTagInput] = useState('');

  // Catalog instance
  const [catalogInstance, setCatalogInstance] = useState<DataCatalog | null>(null);

  // Refs for debouncing and request cancellation
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize catalog
  useEffect(() => {
    const initCatalog = async () => {
      try {
        const instance = catalog ?? new DataCatalog();
        await instance.init();
        setCatalogInstance(instance);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to initialize catalog');
        setLoading(false);
      }
    };
    initCatalog();
  }, [catalog]);

  // Search function with AbortController support
  const performSearch = useCallback(async (signal?: AbortSignal) => {
    if (!catalogInstance) return;

    setLoading(true);
    setError(null);

    try {
      const searchOptions: CatalogSearchOptions = {
        query: query.trim() || undefined,
        category: filters.category || undefined,
        tags: filters.tags.length > 0 ? filters.tags : undefined,
        minVerification: filters.minVerification || undefined,
        priceType: filters.priceType,
        redistributionOnly: filters.redistributionOnly,
        offset: page * pageSize,
        limit: pageSize,
      };

      const result = await catalogInstance.search(searchOptions);

      // Check if request was aborted before updating state
      if (signal?.aborted) return;

      setFeeds(result.feeds);
      setTotalCount(result.total);
      setExecutionTime(result.executionTimeMs ?? 0);
    } catch (err) {
      // Ignore abort errors
      if (err instanceof Error && err.name === 'AbortError') return;
      if (signal?.aborted) return;

      setError(err instanceof Error ? err.message : 'Search failed');
      setFeeds([]);
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [catalogInstance, query, filters, page, pageSize]);

  // Debounced search effect
  useEffect(() => {
    if (!catalogInstance) return;

    // Clear any pending debounce timeout
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    // Abort any in-flight request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Debounce the search
    searchTimeoutRef.current = setTimeout(() => {
      abortControllerRef.current = new AbortController();
      performSearch(abortControllerRef.current.signal);
    }, SEARCH_DEBOUNCE_MS);

    // Cleanup on unmount or dependency change
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [catalogInstance, performSearch]);

  // Handlers
  const handleSearch = (e: Event) => {
    e.preventDefault();
    setPage(0);

    // Cancel debounce and trigger immediate search
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    performSearch(abortControllerRef.current.signal);
  };

  const handleFilterChange = (key: keyof FilterState, value: string | boolean) => {
    setPage(0);
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleAddTag = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && tagInput.trim()) {
      e.preventDefault();
      const newTag = tagInput.trim().toLowerCase();
      if (!filters.tags.includes(newTag)) {
        setFilters((prev) => ({
          ...prev,
          tags: [...prev.tags, newTag],
        }));
      }
      setTagInput('');
      setPage(0);
    }
  };

  const handleRemoveTag = (tag: string) => {
    setFilters((prev) => ({
      ...prev,
      tags: prev.tags.filter((t) => t !== tag),
    }));
    setPage(0);
  };

  const handleFeedClick = (feed: FeedMetadata) => {
    onFeedSelect?.(feed);
  };

  const totalPages = Math.ceil(totalCount / pageSize);

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <h3 style={styles.title}>Data Catalog</h3>

        {/* Search Bar */}
        <form onSubmit={handleSearch as any} style={styles.searchRow}>
          <input
            type="text"
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            placeholder="Search feeds..."
            style={styles.searchInput}
          />
          <button type="submit" style={styles.searchButton}>
            Search
          </button>
        </form>

        {/* Filters */}
        <div style={styles.filtersRow}>
          <div style={styles.filterGroup}>
            <span style={styles.filterLabel}>Category:</span>
            <select
              style={styles.filterSelect}
              value={filters.category}
              onChange={(e) => handleFilterChange('category', (e.target as HTMLSelectElement).value)}
            >
              <option value="">All</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.charAt(0).toUpperCase() + cat.slice(1)}
                </option>
              ))}
            </select>
          </div>

          <div style={styles.filterGroup}>
            <span style={styles.filterLabel}>Verification:</span>
            <select
              style={styles.filterSelect}
              value={filters.minVerification}
              onChange={(e) => handleFilterChange('minVerification', (e.target as HTMLSelectElement).value)}
            >
              <option value="">Any</option>
              {VERIFICATION_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {VERIFICATION_LABELS[level]}
                </option>
              ))}
            </select>
          </div>

          <div style={styles.filterGroup}>
            <span style={styles.filterLabel}>Price:</span>
            <select
              style={styles.filterSelect}
              value={filters.priceType}
              onChange={(e) => handleFilterChange('priceType', (e.target as HTMLSelectElement).value)}
            >
              <option value="all">All</option>
              <option value="free">Free</option>
              <option value="paid">Paid</option>
            </select>
          </div>

          <div style={styles.filterGroup}>
            <label style={{ ...styles.filterLabel, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="checkbox"
                checked={filters.redistributionOnly}
                onChange={(e) => handleFilterChange('redistributionOnly', (e.target as HTMLInputElement).checked)}
              />
              Redistribution allowed only
            </label>
          </div>

          <div style={styles.filterGroup}>
            <span style={styles.filterLabel}>Tags:</span>
            <input
              type="text"
              value={tagInput}
              onInput={(e) => setTagInput((e.target as HTMLInputElement).value)}
              onKeyDown={handleAddTag as any}
              placeholder="Add tag..."
              style={styles.tagInput}
            />
          </div>

          {/* Active Tags */}
          {filters.tags.map((tag) => (
            <span
              key={tag}
              style={{ ...styles.feedTag, cursor: 'pointer' }}
              onClick={() => handleRemoveTag(tag)}
              title="Click to remove"
            >
              {tag} x
            </span>
          ))}
        </div>
      </div>

      {/* Results Info */}
      {!isLoading && !error && (
        <div style={styles.resultsInfo}>
          Found {totalCount} feed{totalCount !== 1 ? 's' : ''}
          {executionTime > 0 && ` (${executionTime.toFixed(1)}ms)`}
        </div>
      )}

      {/* Error State */}
      {error && (
        <div style={{ ...styles.emptyState, color: 'var(--d4-color-error)' }}>
          ☒ {error}
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div style={styles.loading}>
          Loading...
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && feeds.length === 0 && (
        <div style={styles.emptyState}>
          No feeds found. Try adjusting your search or filters.
        </div>
      )}

      {/* Feed Grid */}
      {!isLoading && !error && feeds.length > 0 && (
        <>
          <div style={styles.feedGrid}>
            {feeds.map((feed) => (
              <FeedCard
                key={feed.id}
                feed={feed}
                onClick={() => handleFeedClick(feed)}
              />
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div style={styles.pagination}>
              <button
                style={{
                  ...styles.pageButton,
                  ...(page === 0 ? styles.pageButtonDisabled : {}),
                }}
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Prev
              </button>
              <span style={{ color: 'var(--d4-text-dim)', fontSize: '12px', alignSelf: 'center' }}>
                Page {page + 1} of {totalPages}
              </span>
              <button
                style={{
                  ...styles.pageButton,
                  ...(page >= totalPages - 1 ? styles.pageButtonDisabled : {}),
                }}
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default CatalogBrowser;
