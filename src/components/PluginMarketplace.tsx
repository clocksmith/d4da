/**
 * Plugin Marketplace UI Component
 *
 * Browse, install, and manage community plugins.
 * Displays plugin cards with previews, ratings, and install buttons.
 */
import { useState, useEffect, useCallback } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import type {
  PluginManifest,
  PluginRegistryEntry,
  InstalledPlugin,
  PluginId,
} from '../plugins/types';
import { PluginHost, pluginHost } from '../plugins/host';
import { getExamplePlugins } from '../plugins/examples';

// =============================================================================
// Types
// =============================================================================

interface PluginMarketplaceProps {
  /** Plugin host instance */
  host?: PluginHost;
  /** Callback when a plugin is installed */
  onInstall?: (manifest: PluginManifest) => void;
  /** Callback when a plugin is uninstalled */
  onUninstall?: (pluginId: PluginId) => void;
  /** Callback when a plugin is launched */
  onLaunch?: (pluginId: PluginId) => void;
}

type TabType = 'browse' | 'installed';

// =============================================================================
// Mock Registry Data
// =============================================================================

function getRegistryPlugins(): PluginRegistryEntry[] {
  const examples = getExamplePlugins();

  return examples.map((p, i) => ({
    manifest: p.manifest,
    downloadUrl: `https://plugins.d4da.network/${p.manifest.id}/latest.js`,
    publisher: '0x0000000000000000000000000000000000000000' as any,
    publishedAt: Date.now() - (30 - i * 10) * 86400000,
    updatedAt: Date.now() - i * 86400000,
    downloads: Math.floor(Math.random() * 10000) + 100,
    rating: 4 + Math.random(),
    ratingCount: Math.floor(Math.random() * 500) + 10,
    verified: true,
  }));
}

// =============================================================================
// Styles
// =============================================================================

const styles = {
  container: {
    padding: '16px',
    background: '#0a0a0a',
    color: '#ccc',
    fontFamily: 'monospace',
    minHeight: '400px',
  },
  header: {
    marginBottom: '16px',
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
  tabs: {
    display: 'flex',
    gap: '4px',
    marginBottom: '16px',
    borderBottom: '1px solid #333',
    paddingBottom: '8px',
  },
  tab: {
    padding: '8px 16px',
    background: 'transparent',
    border: 'none',
    color: '#888',
    fontSize: '14px',
    cursor: 'pointer',
    borderRadius: '4px 4px 0 0',
    transition: 'color 0.2s, background 0.2s',
  },
  tabActive: {
    color: '#00ff41',
    background: '#1a1a1a',
  },
  searchRow: {
    display: 'flex',
    gap: '8px',
    marginBottom: '16px',
  },
  searchInput: {
    flex: 1,
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#fff',
    fontSize: '14px',
    outline: 'none',
  },
  categoryFilter: {
    padding: '8px 12px',
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '4px',
    color: '#ccc',
    fontSize: '14px',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '16px',
  },
  card: {
    background: '#1a1a1a',
    border: '1px solid #333',
    borderRadius: '8px',
    overflow: 'hidden',
    transition: 'border-color 0.2s, transform 0.1s',
  },
  cardHover: {
    borderColor: '#00ff41',
    transform: 'translateY(-2px)',
  },
  cardPreview: {
    height: '120px',
    background: '#0f0f0f',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '48px',
    borderBottom: '1px solid #333',
  },
  cardBody: {
    padding: '12px',
  },
  cardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '8px',
  },
  cardTitle: {
    margin: 0,
    fontSize: '14px',
    color: '#fff',
    fontWeight: 'bold',
  },
  cardVersion: {
    fontSize: '10px',
    color: '#666',
    background: '#252525',
    padding: '2px 6px',
    borderRadius: '3px',
  },
  cardDescription: {
    fontSize: '12px',
    color: '#888',
    marginBottom: '12px',
    lineHeight: '1.4',
    height: '34px',
    overflow: 'hidden',
  },
  cardMeta: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '11px',
    color: '#666',
    marginBottom: '12px',
  },
  cardRating: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  cardStar: {
    color: '#ffd700',
  },
  cardDownloads: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  cardTags: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '4px',
    marginBottom: '12px',
  },
  cardTag: {
    padding: '2px 6px',
    background: '#252525',
    borderRadius: '3px',
    fontSize: '10px',
    color: '#888',
  },
  cardPrice: {
    fontSize: '12px',
    fontWeight: 'bold',
    marginBottom: '12px',
  },
  cardPriceFree: {
    color: '#00ff41',
  },
  cardPricePaid: {
    color: '#ffd700',
  },
  cardActions: {
    display: 'flex',
    gap: '8px',
  },
  button: {
    flex: 1,
    padding: '8px 12px',
    border: 'none',
    borderRadius: '4px',
    fontSize: '12px',
    fontWeight: 'bold',
    cursor: 'pointer',
    transition: 'opacity 0.2s',
  },
  buttonPrimary: {
    background: '#00ff41',
    color: '#000',
  },
  buttonSecondary: {
    background: '#333',
    color: '#ccc',
  },
  buttonDanger: {
    background: '#ff4444',
    color: '#fff',
  },
  buttonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
  emptyState: {
    textAlign: 'center' as const,
    padding: '40px',
    color: '#666',
  },
  verifiedBadge: {
    color: '#00ff41',
    fontSize: '12px',
    marginLeft: '4px',
  },
};

// =============================================================================
// Plugin Card Component
// =============================================================================

interface PluginCardProps {
  entry: PluginRegistryEntry;
  isInstalled: boolean;
  onInstall: () => void;
  onUninstall: () => void;
  onLaunch: () => void;
}

const PluginCard: FunctionComponent<PluginCardProps> = ({
  entry,
  isInstalled,
  onInstall,
  onUninstall,
  onLaunch,
}) => {
  const [isHovered, setHovered] = useState(false);
  const manifest = entry.manifest;

  const formatDownloads = (count: number): string => {
    if (count >= 1000) return `${(count / 1000).toFixed(1)}K`;
    return count.toString();
  };

  const formatPrice = () => {
    if (manifest.pricing.type === 'free') {
      return <span style={{ ...styles.cardPrice, ...styles.cardPriceFree }}>Free</span>;
    }
    const amount = manifest.pricing.amount ?? 0;
    const currency = manifest.pricing.currency ?? 'sats';
    return (
      <span style={{ ...styles.cardPrice, ...styles.cardPricePaid }}>
        {amount} {currency}
        {manifest.pricing.type === 'subscription' && `/${manifest.pricing.period ?? 'mo'}`}
      </span>
    );
  };

  return (
    <div
      style={{
        ...styles.card,
        ...(isHovered ? styles.cardHover : {}),
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Preview */}
      <div style={styles.cardPreview}>
        {manifest.icon ?? '🔌'}
      </div>

      {/* Body */}
      <div style={styles.cardBody}>
        <div style={styles.cardHeader}>
          <div>
            <h4 style={styles.cardTitle}>
              {manifest.name}
              {entry.verified && <span style={styles.verifiedBadge} title="Verified">★</span>}
            </h4>
            <div style={{ fontSize: '10px', color: '#666', marginTop: '2px' }}>
              by {manifest.author}
            </div>
          </div>
          <span style={styles.cardVersion}>v{manifest.version}</span>
        </div>

        <p style={styles.cardDescription}>{manifest.description}</p>

        <div style={styles.cardMeta}>
          <div style={styles.cardRating}>
            <span style={styles.cardStar}>★</span>
            <span>{entry.rating.toFixed(1)}</span>
            <span>({entry.ratingCount})</span>
          </div>
          <div style={styles.cardDownloads}>
            <span>↓</span>
            <span>{formatDownloads(entry.downloads)}</span>
          </div>
        </div>

        {manifest.tags && manifest.tags.length > 0 && (
          <div style={styles.cardTags}>
            {manifest.tags.slice(0, 3).map((tag) => (
              <span key={tag} style={styles.cardTag}>{tag}</span>
            ))}
          </div>
        )}

        {formatPrice()}

        <div style={styles.cardActions}>
          {isInstalled ? (
            <>
              <button
                style={{ ...styles.button, ...styles.buttonPrimary }}
                onClick={onLaunch}
              >
                Launch
              </button>
              <button
                style={{ ...styles.button, ...styles.buttonDanger }}
                onClick={onUninstall}
              >
                Uninstall
              </button>
            </>
          ) : (
            <button
              style={{ ...styles.button, ...styles.buttonPrimary }}
              onClick={onInstall}
            >
              Install
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// =============================================================================
// Installed Plugin Card Component
// =============================================================================

interface InstalledCardProps {
  plugin: InstalledPlugin;
  onUninstall: () => void;
  onLaunch: () => void;
}

const InstalledCard: FunctionComponent<InstalledCardProps> = ({
  plugin,
  onUninstall,
  onLaunch,
}) => {
  const [isHovered, setHovered] = useState(false);
  const manifest = plugin.manifest;

  const formatDate = (ts: number) => {
    return new Date(ts).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <div
      style={{
        ...styles.card,
        ...(isHovered ? styles.cardHover : {}),
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div style={styles.cardPreview}>
        {manifest.icon ?? '🔌'}
      </div>

      <div style={styles.cardBody}>
        <div style={styles.cardHeader}>
          <h4 style={styles.cardTitle}>{manifest.name}</h4>
          <span style={styles.cardVersion}>v{manifest.version}</span>
        </div>

        <p style={styles.cardDescription}>{manifest.description}</p>

        <div style={styles.cardMeta}>
          <span>Installed: {formatDate(plugin.installedAt)}</span>
          {plugin.updateAvailable && (
            <span style={{ color: '#ffd700' }}>Update available</span>
          )}
        </div>

        <div style={styles.cardActions}>
          <button
            style={{ ...styles.button, ...styles.buttonPrimary }}
            onClick={onLaunch}
          >
            Launch
          </button>
          <button
            style={{ ...styles.button, ...styles.buttonDanger }}
            onClick={onUninstall}
          >
            Uninstall
          </button>
        </div>
      </div>
    </div>
  );
};

// =============================================================================
// Main Component
// =============================================================================

export const PluginMarketplace: FunctionComponent<PluginMarketplaceProps> = ({
  host = pluginHost,
  onInstall,
  onUninstall,
  onLaunch,
}) => {
  // State
  const [activeTab, setActiveTab] = useState<TabType>('browse');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [registryPlugins, setRegistryPlugins] = useState<PluginRegistryEntry[]>([]);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledPlugin[]>([]);
  const [isLoading, setLoading] = useState(true);

  // Load data
  useEffect(() => {
    // Load registry plugins (mock)
    setRegistryPlugins(getRegistryPlugins());

    // Load installed plugins
    setInstalledPlugins(host.getInstalled());

    setLoading(false);
  }, [host]);

  // Check if installed
  const isPluginInstalled = useCallback((pluginId: PluginId): boolean => {
    return installedPlugins.some((p) => p.manifest.id === pluginId);
  }, [installedPlugins]);

  // Handlers
  const handleInstall = useCallback(async (entry: PluginRegistryEntry) => {
    try {
      // Get bundle from examples
      const examples = getExamplePlugins();
      const example = examples.find((e) => e.manifest.id === entry.manifest.id);

      if (example) {
        await host.install(entry.manifest, example.bundle);
        setInstalledPlugins(host.getInstalled());
        onInstall?.(entry.manifest);
      }
    } catch (err) {
      console.error('Install failed:', err);
    }
  }, [host, onInstall]);

  const handleUninstall = useCallback(async (pluginId: PluginId) => {
    try {
      await host.uninstall(pluginId);
      setInstalledPlugins(host.getInstalled());
      onUninstall?.(pluginId);
    } catch (err) {
      console.error('Uninstall failed:', err);
    }
  }, [host, onUninstall]);

  const handleLaunch = useCallback((pluginId: PluginId) => {
    onLaunch?.(pluginId);
  }, [onLaunch]);

  // Filter plugins
  const filteredRegistry = registryPlugins.filter((entry) => {
    const manifest = entry.manifest;
    const matchesSearch = !searchQuery ||
      manifest.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      manifest.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      manifest.tags?.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCategory = !categoryFilter || manifest.category === categoryFilter;

    return matchesSearch && matchesCategory;
  });

  const filteredInstalled = installedPlugins.filter((plugin) => {
    const manifest = plugin.manifest;
    return !searchQuery ||
      manifest.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      manifest.description.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <h3 style={styles.title}>Plugin Marketplace</h3>
        <p style={styles.subtitle}>
          Extend D4DA with community-built visualizations and tools
        </p>
      </div>

      {/* Tabs */}
      <div style={styles.tabs}>
        <button
          style={{
            ...styles.tab,
            ...(activeTab === 'browse' ? styles.tabActive : {}),
          }}
          onClick={() => setActiveTab('browse')}
        >
          Browse ({registryPlugins.length})
        </button>
        <button
          style={{
            ...styles.tab,
            ...(activeTab === 'installed' ? styles.tabActive : {}),
          }}
          onClick={() => setActiveTab('installed')}
        >
          Installed ({installedPlugins.length})
        </button>
      </div>

      {/* Search & Filters */}
      <div style={styles.searchRow}>
        <input
          type="text"
          value={searchQuery}
          onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
          placeholder="Search plugins..."
          style={styles.searchInput}
        />
        {activeTab === 'browse' && (
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter((e.target as HTMLSelectElement).value)}
            style={styles.categoryFilter}
          >
            <option value="">All Categories</option>
            <option value="visualization">Visualization</option>
            <option value="analysis">Analysis</option>
            <option value="export">Export</option>
            <option value="utility">Utility</option>
          </select>
        )}
      </div>

      {/* Loading */}
      {isLoading && (
        <div style={styles.emptyState}>Loading...</div>
      )}

      {/* Browse Tab */}
      {!isLoading && activeTab === 'browse' && (
        <>
          {filteredRegistry.length === 0 ? (
            <div style={styles.emptyState}>
              No plugins found matching your search.
            </div>
          ) : (
            <div style={styles.grid}>
              {filteredRegistry.map((entry) => (
                <PluginCard
                  key={entry.manifest.id}
                  entry={entry}
                  isInstalled={isPluginInstalled(entry.manifest.id)}
                  onInstall={() => handleInstall(entry)}
                  onUninstall={() => handleUninstall(entry.manifest.id)}
                  onLaunch={() => handleLaunch(entry.manifest.id)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Installed Tab */}
      {!isLoading && activeTab === 'installed' && (
        <>
          {filteredInstalled.length === 0 ? (
            <div style={styles.emptyState}>
              {installedPlugins.length === 0
                ? 'No plugins installed. Browse the marketplace to get started.'
                : 'No installed plugins match your search.'}
            </div>
          ) : (
            <div style={styles.grid}>
              {filteredInstalled.map((plugin) => (
                <InstalledCard
                  key={plugin.manifest.id}
                  plugin={plugin}
                  onUninstall={() => handleUninstall(plugin.manifest.id)}
                  onLaunch={() => handleLaunch(plugin.manifest.id)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default PluginMarketplace;
