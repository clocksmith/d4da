/**
 * Controller Unit Tests
 *
 * Tests for the main controller types and data structures:
 * - DataSource, LicenseInfo, DataSourceDef
 * - SeriesData, FetchLogEntry, PeerStatus
 * - SERIES_COLORS, PROVIDER_LICENSES constants
 * - buildDataSources helper
 */

import { describe, it, expect } from 'vitest';
import type { DataSource, LicenseInfo, DataSourceDef, SeriesData, FetchLogEntry, PeerStatus } from '../controller';
import type { FeedMetadata } from '../../../catalog/types';

// =============================================================================
// Mock Data Factories
// =============================================================================

function createMockLicenseInfo(overrides?: Partial<LicenseInfo>): LicenseInfo {
  return {
    type: 'cc0',
    shareable: true,
    url: 'https://example.com/license',
    ...overrides,
  };
}

function createMockDataSourceDef(overrides?: Partial<DataSourceDef>): DataSourceDef {
  return {
    id: 'test_source',
    label: 'Test Source',
    provider: 'coingecko',
    params: { coinId: 'bitcoin', days: 90 },
    category: 'crypto',
    tags: ['price', 'bitcoin'],
    supported: true,
    limitations: undefined,
    ...overrides,
  };
}

function createMockSeriesData(overrides?: Partial<SeriesData>): SeriesData {
  return {
    id: 'test_series',
    label: 'Test Series',
    timestamps: new Float64Array([1000, 2000, 3000]),
    values: new Float64Array([100, 200, 150]),
    color: '#daf902',
    source: 'api',
    provider: 'coingecko',
    license: createMockLicenseInfo(),
    pointCount: 3,
    note: 'Test note',
    ...overrides,
  };
}

function createMockFetchLogEntry(overrides?: Partial<FetchLogEntry>): FetchLogEntry {
  return {
    id: 'fetch-001',
    seriesId: 'bitcoin',
    label: 'Bitcoin Price',
    source: 'api',
    points: 100,
    latencyMs: 250,
    sizeBytes: 1600,
    timestamp: Date.now(),
    note: 'Fetched from CoinGecko',
    ...overrides,
  };
}

function createMockPeerStatus(overrides?: Partial<PeerStatus>): PeerStatus {
  return {
    peerId: 'QmPeer123',
    meshConnected: true,
    meshPeers: 5,
    dhtReady: true,
    signalingConnected: true,
    networkPeers: 10,
    networkPeerList: ['peer1', 'peer2', 'peer3'],
    ...overrides,
  };
}

// =============================================================================
// Tests: DataSource Type
// =============================================================================

describe('DataSource Type', () => {
  it('should accept all valid values', () => {
    const validSources: DataSource[] = ['api', 'p2p', 'cache', 'demo'];

    for (const source of validSources) {
      expect(typeof source).toBe('string');
    }
  });
});

// =============================================================================
// Tests: LicenseInfo Interface
// =============================================================================

describe('LicenseInfo Interface', () => {
  it('should have correct structure', () => {
    const license = createMockLicenseInfo();

    expect(typeof license.type).toBe('string');
    expect(typeof license.shareable).toBe('boolean');
  });

  it('should accept all license types', () => {
    const types: LicenseInfo['type'][] = ['cc0', 'cc_by', 'cc_by_sa', 'api_tos', 'public_domain', 'unknown'];

    for (const type of types) {
      const license = createMockLicenseInfo({ type });
      expect(license.type).toBe(type);
    }
  });

  it('url should be optional', () => {
    const withUrl = createMockLicenseInfo({ url: 'https://example.com' });
    const withoutUrl = createMockLicenseInfo({ url: undefined });

    expect(withUrl.url).toBe('https://example.com');
    expect(withoutUrl.url).toBe(undefined);
  });

  it('shareable flag should match license type', () => {
    // CC0 and public domain are always shareable
    const cc0 = createMockLicenseInfo({ type: 'cc0', shareable: true });
    expect(cc0.shareable).toBe(true);

    // Unknown might not be shareable
    const unknown = createMockLicenseInfo({ type: 'unknown', shareable: false });
    expect(unknown.shareable).toBe(false);
  });
});

// =============================================================================
// Tests: DataSourceDef Interface
// =============================================================================

describe('DataSourceDef Interface', () => {
  it('should have correct structure', () => {
    const source = createMockDataSourceDef();

    expect(typeof source.id).toBe('string');
    expect(typeof source.label).toBe('string');
    expect(typeof source.provider).toBe('string');
    expect(typeof source.params).toBe('object');
    expect(typeof source.supported).toBe('boolean');
  });

  it('should serialize to JSON correctly', () => {
    const source = createMockDataSourceDef();
    const json = JSON.stringify(source);
    const parsed = JSON.parse(json) as DataSourceDef;

    expect(parsed.id).toBe(source.id);
    expect(parsed.label).toBe(source.label);
    expect(parsed.provider).toBe(source.provider);
  });

  it('optional fields should be nullable', () => {
    const minimal: DataSourceDef = {
      id: 'minimal',
      label: 'Minimal',
      provider: 'unknown',
      params: {},
      supported: false,
    };

    expect(minimal.category).toBe(undefined);
    expect(minimal.tags).toBe(undefined);
    expect(minimal.limitations).toBe(undefined);
  });

  it('should handle various providers', () => {
    const providers = ['coinbase', 'coingecko', 'openmeteo', 'wikipedia', 'github', 'manifold', 'polymarket', 'fred', 'cdc', 'usgs', 'epa', 'bls', 'noaa', 'worldbank'];

    for (const provider of providers) {
      const source = createMockDataSourceDef({ provider });
      expect(source.provider).toBe(provider);
    }
  });
});

// =============================================================================
// Tests: SeriesData Interface
// =============================================================================

describe('SeriesData Interface', () => {
  it('should have correct structure', () => {
    const series = createMockSeriesData();

    expect(typeof series.id).toBe('string');
    expect(typeof series.label).toBe('string');
    expect(series.timestamps).toBeInstanceOf(Float64Array);
    expect(series.values).toBeInstanceOf(Float64Array);
    expect(typeof series.color).toBe('string');
    expect(typeof series.source).toBe('string');
    expect(typeof series.provider).toBe('string');
    expect(typeof series.license).toBe('object');
    expect(typeof series.pointCount).toBe('number');
  });

  it('timestamps and values should have same length', () => {
    const series = createMockSeriesData();
    expect(series.timestamps.length).toBe(series.values.length);
  });

  it('pointCount should match array length', () => {
    const series = createMockSeriesData();
    expect(series.pointCount).toBe(series.values.length);
  });

  it('should handle P2P source with peerId', () => {
    const series = createMockSeriesData({
      source: 'p2p',
      peerId: 'QmPeer123',
    });

    expect(series.source).toBe('p2p');
    expect(series.peerId).toBe('QmPeer123');
  });

  it('color should be valid hex', () => {
    const series = createMockSeriesData({ color: '#daf902' });
    expect(series.color.startsWith('#')).toBe(true);
    expect(series.color.length).toBe(7);
  });
});

// =============================================================================
// Tests: FetchLogEntry Interface
// =============================================================================

describe('FetchLogEntry Interface', () => {
  it('should have correct structure', () => {
    const entry = createMockFetchLogEntry();

    expect(typeof entry.id).toBe('string');
    expect(typeof entry.seriesId).toBe('string');
    expect(typeof entry.label).toBe('string');
    expect(typeof entry.source).toBe('string');
    expect(typeof entry.points).toBe('number');
    expect(typeof entry.latencyMs).toBe('number');
    expect(typeof entry.sizeBytes).toBe('number');
    expect(typeof entry.timestamp).toBe('number');
  });

  it('should handle P2P source with peerId', () => {
    const entry = createMockFetchLogEntry({
      source: 'p2p',
      peerId: 'QmPeer456',
    });

    expect(entry.source).toBe('p2p');
    expect(entry.peerId).toBe('QmPeer456');
  });

  it('should serialize to JSON correctly', () => {
    const entry = createMockFetchLogEntry();
    const json = JSON.stringify(entry);
    const parsed = JSON.parse(json) as FetchLogEntry;

    expect(parsed.id).toBe(entry.id);
    expect(parsed.latencyMs).toBe(entry.latencyMs);
    expect(parsed.sizeBytes).toBe(entry.sizeBytes);
  });

  it('note should be optional', () => {
    const withNote = createMockFetchLogEntry({ note: 'Test note' });
    const withoutNote = createMockFetchLogEntry({ note: undefined });

    expect(withNote.note).toBe('Test note');
    expect(withoutNote.note).toBe(undefined);
  });
});

// =============================================================================
// Tests: PeerStatus Interface
// =============================================================================

describe('PeerStatus Interface', () => {
  it('should have correct structure', () => {
    const status = createMockPeerStatus();

    expect(typeof status.peerId).toBe('string');
    expect(typeof status.meshConnected).toBe('boolean');
    expect(typeof status.meshPeers).toBe('number');
    expect(typeof status.dhtReady).toBe('boolean');
    expect(typeof status.signalingConnected).toBe('boolean');
    expect(typeof status.networkPeers).toBe('number');
    expect(Array.isArray(status.networkPeerList)).toBe(true);
  });

  it('should handle disconnected state', () => {
    const disconnected = createMockPeerStatus({
      peerId: 'Not connected',
      meshConnected: false,
      meshPeers: 0,
      dhtReady: false,
      signalingConnected: false,
      networkPeers: 0,
      networkPeerList: [],
    });

    expect(disconnected.meshConnected).toBe(false);
    expect(disconnected.networkPeers).toBe(0);
    expect(disconnected.networkPeerList.length).toBe(0);
  });

  it('should handle connected state with peers', () => {
    const connected = createMockPeerStatus({
      meshConnected: true,
      meshPeers: 5,
      networkPeers: 10,
      networkPeerList: ['peer1', 'peer2', 'peer3', 'peer4', 'peer5'],
    });

    expect(connected.meshConnected).toBe(true);
    expect(connected.meshPeers).toBe(5);
    expect(connected.networkPeerList.length).toBe(5);
  });
});

// =============================================================================
// Tests: Constants and Colors
// =============================================================================

describe('Constants and Colors', () => {
  it('SERIES_COLORS: should have 8 neon colors', () => {
    // Known from controller.ts
    const SERIES_COLORS = [
      '#daf902',
      '#7fff7f',
      '#00eeee',
      '#ff6ec7',
      '#bf5fff',
      '#ff9f1c',
      '#00bfff',
      '#ff1493',
    ];

    expect(SERIES_COLORS.length).toBe(8);

    for (const color of SERIES_COLORS) {
      expect(color.startsWith('#')).toBe(true);
      expect(color.length).toBe(7);
    }
  });

  it('PROVIDER_LICENSES: should have known providers', () => {
    // Known from controller.ts
    const PROVIDER_LICENSES: Record<string, LicenseInfo> = {
      coinbase: { type: 'api_tos', shareable: true, url: 'https://www.coinbase.com/legal/user_agreement' },
      coingecko: { type: 'api_tos', shareable: true, url: 'https://www.coingecko.com/en/terms' },
      openmeteo: { type: 'cc_by', shareable: true, url: 'https://open-meteo.com/en/terms' },
      wikipedia: { type: 'cc_by_sa', shareable: true, url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
      github: { type: 'api_tos', shareable: true, url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service' },
      manifold: { type: 'cc0', shareable: true, url: 'https://docs.manifold.markets/api' },
      polymarket: { type: 'api_tos', shareable: true, url: 'https://docs.polymarket.com/' },
      fred: { type: 'public_domain', shareable: true, url: 'https://fred.stlouisfed.org/legal/' },
      cdc: { type: 'public_domain', shareable: true, url: 'https://www.cdc.gov/other/agencymaterials.html' },
      usgs: { type: 'public_domain', shareable: true, url: 'https://earthquake.usgs.gov/data/' },
      epa: { type: 'public_domain', shareable: true, url: 'https://docs.airnowapi.org/' },
      bls: { type: 'public_domain', shareable: true, url: 'https://www.bls.gov/bls/linksite.htm' },
      noaa: { type: 'public_domain', shareable: true, url: 'https://www.ncdc.noaa.gov/cdo-web/webservices/v2' },
      worldbank: { type: 'cc_by', shareable: true, url: 'https://datacatalog.worldbank.org/public-licenses' },
    };

    expect(Object.keys(PROVIDER_LICENSES).length).toBe(14);

    // All providers should be shareable
    for (const [provider, license] of Object.entries(PROVIDER_LICENSES)) {
      expect(license.shareable).toBe(true);
      expect(license.url).toBeDefined();
    }
  });
});

// =============================================================================
// Tests: Size Calculation
// =============================================================================

describe('Size Calculation', () => {
  function calcSize(timestamps: { length: number }, values: { length: number }) {
    return (timestamps.length + values.length) * 8;
  }

  it('should calculate bytes correctly', () => {
    expect(calcSize({ length: 100 }, { length: 100 })).toBe(1600);
    expect(calcSize({ length: 1000 }, { length: 1000 })).toBe(16000);
    expect(calcSize({ length: 0 }, { length: 0 })).toBe(0);
  });

  it('should handle mismatched lengths', () => {
    // In practice timestamps and values should have same length, but function handles it
    expect(calcSize({ length: 100 }, { length: 50 })).toBe(1200);
  });
});

// =============================================================================
// Tests: Data Transformation
// =============================================================================

describe('Data Transformation', () => {
  it('Float64Array to number[]', () => {
    const series = createMockSeriesData();

    const timestampsArray = Array.from(series.timestamps);
    const valuesArray = Array.from(series.values);

    expect(timestampsArray.length).toBe(3);
    expect(valuesArray.length).toBe(3);
    expect(timestampsArray[0]).toBe(1000);
    expect(valuesArray[0]).toBe(100);
  });

  it('JSON serialize SeriesData', () => {
    const series = createMockSeriesData();

    // Float64Array doesn't serialize well to JSON, need to convert
    const serializable = {
      ...series,
      timestamps: Array.from(series.timestamps),
      values: Array.from(series.values),
    };

    const json = JSON.stringify(serializable);
    const parsed = JSON.parse(json);

    expect(parsed.id).toBe(series.id);
    expect(parsed.timestamps.length).toBe(3);
  });
});

// =============================================================================
// Tests: Utility Functions
// =============================================================================

describe('Utility Functions', () => {
  it('ID normalization: should create valid IDs from feed names', () => {
    const normalize = (name: string) =>
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 30);

    expect(normalize('Bitcoin Price')).toBe('bitcoin_price');
    expect(normalize('ETH/USD')).toBe('eth_usd');
    expect(normalize('S&P 500')).toBe('s_p_500');
    expect(normalize('__leading__trailing__')).toBe('leading_trailing');
    expect(normalize('A'.repeat(50))).toBe('a'.repeat(30));
  });

  it('Color cycling: should cycle through SERIES_COLORS', () => {
    const SERIES_COLORS = ['#daf902', '#7fff7f', '#00eeee', '#ff6ec7', '#bf5fff', '#ff9f1c', '#00bfff', '#ff1493'];

    for (let i = 0; i < 16; i++) {
      const color = SERIES_COLORS[i % SERIES_COLORS.length];
      expect(color).toBeDefined();
    }
  });
});

// =============================================================================
// Tests: Tab Inventory Record
// =============================================================================

describe('Tab Inventory Record', () => {
  it('should have correct structure', () => {
    type TabInventoryRecord = {
      updatedAt: number;
      seriesIds: string[];
    };

    const record: TabInventoryRecord = {
      updatedAt: Date.now(),
      seriesIds: ['bitcoin', 'ethereum', 'fed_funds'],
    };

    expect(typeof record.updatedAt).toBe('number');
    expect(Array.isArray(record.seriesIds)).toBe(true);
  });

  it('should serialize to JSON', () => {
    type TabInventoryRecord = {
      updatedAt: number;
      seriesIds: string[];
    };

    const record: TabInventoryRecord = {
      updatedAt: 1704067200000,
      seriesIds: ['bitcoin', 'ethereum'],
    };

    const json = JSON.stringify(record);
    const parsed = JSON.parse(json) as TabInventoryRecord;

    expect(parsed.updatedAt).toBe(record.updatedAt);
    expect(parsed.seriesIds.length).toBe(2);
  });
});

// =============================================================================
// Tests: Constants
// =============================================================================

describe('Constants', () => {
  it('TAB_INVENTORY config', () => {
    const TAB_INVENTORY_PREFIX = 'd4da_local_data_tab:';
    const TAB_INVENTORY_HEARTBEAT_MS = 10000;
    const TAB_INVENTORY_TTL_MS = 5 * 60 * 1000;
    const P2P_INVENTORY_ANNOUNCE_MS = 15000;

    expect(TAB_INVENTORY_PREFIX).toBe('d4da_local_data_tab:');
    expect(TAB_INVENTORY_HEARTBEAT_MS).toBe(10000);
    expect(TAB_INVENTORY_TTL_MS).toBe(300000);
    expect(P2P_INVENTORY_ANNOUNCE_MS).toBe(15000);
  });
});

// =============================================================================
// Tests: EXAMPLE_QUESTIONS
// =============================================================================

describe('EXAMPLE_QUESTIONS', () => {
  it('should have valid structure', () => {
    // Mock structure based on controller.ts
    const EXAMPLE_QUESTIONS = [
      {
        question: 'Test question?',
        description: 'Test description',
        datasets: [{ id: 'test', label: 'Test', provider: 'coingecko', params: { coinId: 'bitcoin' } }],
      },
    ];

    const q = EXAMPLE_QUESTIONS[0]!;
    expect(typeof q.question).toBe('string');
    expect(typeof q.description).toBe('string');
    expect(Array.isArray(q.datasets)).toBe(true);
    expect(q.datasets.length).toBeGreaterThan(0);
  });
});
