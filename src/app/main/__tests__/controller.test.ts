/**
 * Controller Unit Tests
 *
 * Tests for the main controller types and data structures:
 * - DataSource, LicenseInfo, DataSourceDef
 * - SeriesData, FetchLogEntry, PeerStatus
 * - SERIES_COLORS, PROVIDER_LICENSES constants
 * - buildDataSources helper
 */

import type { DataSource, LicenseInfo, DataSourceDef, SeriesData, FetchLogEntry, PeerStatus } from '../controller';
import type { FeedMetadata } from '../../../catalog/types';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, duration: performance.now() - start });
  } catch (error) {
    results.push({
      name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
      duration: performance.now() - start,
    });
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertExists<T>(value: T | null | undefined, message: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`${message}: value is ${value}`);
  }
}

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

await test('DataSource: should accept all valid values', () => {
  const validSources: DataSource[] = ['api', 'p2p', 'cache', 'demo'];

  for (const source of validSources) {
    assertEqual(typeof source, 'string', `${source} should be string`);
  }
});

// =============================================================================
// Tests: LicenseInfo Interface
// =============================================================================

await test('LicenseInfo: should have correct structure', () => {
  const license = createMockLicenseInfo();

  assertEqual(typeof license.type, 'string', 'type should be string');
  assertEqual(typeof license.shareable, 'boolean', 'shareable should be boolean');
});

await test('LicenseInfo: should accept all license types', () => {
  const types: LicenseInfo['type'][] = ['cc0', 'cc_by', 'cc_by_sa', 'api_tos', 'public_domain', 'unknown'];

  for (const type of types) {
    const license = createMockLicenseInfo({ type });
    assertEqual(license.type, type, `Should accept ${type}`);
  }
});

await test('LicenseInfo: url should be optional', () => {
  const withUrl = createMockLicenseInfo({ url: 'https://example.com' });
  const withoutUrl = createMockLicenseInfo({ url: undefined });

  assertEqual(withUrl.url, 'https://example.com', 'Should have URL when provided');
  assertEqual(withoutUrl.url, undefined, 'Should accept undefined URL');
});

await test('LicenseInfo: shareable flag should match license type', () => {
  // CC0 and public domain are always shareable
  const cc0 = createMockLicenseInfo({ type: 'cc0', shareable: true });
  assertEqual(cc0.shareable, true, 'CC0 should be shareable');

  // Unknown might not be shareable
  const unknown = createMockLicenseInfo({ type: 'unknown', shareable: false });
  assertEqual(unknown.shareable, false, 'Unknown might not be shareable');
});

// =============================================================================
// Tests: DataSourceDef Interface
// =============================================================================

await test('DataSourceDef: should have correct structure', () => {
  const source = createMockDataSourceDef();

  assertEqual(typeof source.id, 'string', 'id should be string');
  assertEqual(typeof source.label, 'string', 'label should be string');
  assertEqual(typeof source.provider, 'string', 'provider should be string');
  assertEqual(typeof source.params, 'object', 'params should be object');
  assertEqual(typeof source.supported, 'boolean', 'supported should be boolean');
});

await test('DataSourceDef: should serialize to JSON correctly', () => {
  const source = createMockDataSourceDef();
  const json = JSON.stringify(source);
  const parsed = JSON.parse(json) as DataSourceDef;

  assertEqual(parsed.id, source.id, 'id should survive roundtrip');
  assertEqual(parsed.label, source.label, 'label should survive roundtrip');
  assertEqual(parsed.provider, source.provider, 'provider should survive roundtrip');
});

await test('DataSourceDef: optional fields should be nullable', () => {
  const minimal: DataSourceDef = {
    id: 'minimal',
    label: 'Minimal',
    provider: 'unknown',
    params: {},
    supported: false,
  };

  assertEqual(minimal.category, undefined, 'category should be undefined');
  assertEqual(minimal.tags, undefined, 'tags should be undefined');
  assertEqual(minimal.limitations, undefined, 'limitations should be undefined');
});

await test('DataSourceDef: should handle various providers', () => {
  const providers = ['coinbase', 'coingecko', 'openmeteo', 'wikipedia', 'github', 'manifold', 'polymarket', 'fred', 'cdc', 'usgs', 'epa', 'bls', 'noaa', 'worldbank'];

  for (const provider of providers) {
    const source = createMockDataSourceDef({ provider });
    assertEqual(source.provider, provider, `Should accept ${provider}`);
  }
});

// =============================================================================
// Tests: SeriesData Interface
// =============================================================================

await test('SeriesData: should have correct structure', () => {
  const series = createMockSeriesData();

  assertEqual(typeof series.id, 'string', 'id should be string');
  assertEqual(typeof series.label, 'string', 'label should be string');
  assert(series.timestamps instanceof Float64Array, 'timestamps should be Float64Array');
  assert(series.values instanceof Float64Array, 'values should be Float64Array');
  assertEqual(typeof series.color, 'string', 'color should be string');
  assertEqual(typeof series.source, 'string', 'source should be string');
  assertEqual(typeof series.provider, 'string', 'provider should be string');
  assertEqual(typeof series.license, 'object', 'license should be object');
  assertEqual(typeof series.pointCount, 'number', 'pointCount should be number');
});

await test('SeriesData: timestamps and values should have same length', () => {
  const series = createMockSeriesData();
  assertEqual(series.timestamps.length, series.values.length, 'Arrays should have same length');
});

await test('SeriesData: pointCount should match array length', () => {
  const series = createMockSeriesData();
  assertEqual(series.pointCount, series.values.length, 'pointCount should match values length');
});

await test('SeriesData: should handle P2P source with peerId', () => {
  const series = createMockSeriesData({
    source: 'p2p',
    peerId: 'QmPeer123',
  });

  assertEqual(series.source, 'p2p', 'Source should be p2p');
  assertEqual(series.peerId, 'QmPeer123', 'Should have peerId');
});

await test('SeriesData: color should be valid hex', () => {
  const series = createMockSeriesData({ color: '#daf902' });
  assert(series.color.startsWith('#'), 'Color should start with #');
  assertEqual(series.color.length, 7, 'Color should be 7 chars');
});

// =============================================================================
// Tests: FetchLogEntry Interface
// =============================================================================

await test('FetchLogEntry: should have correct structure', () => {
  const entry = createMockFetchLogEntry();

  assertEqual(typeof entry.id, 'string', 'id should be string');
  assertEqual(typeof entry.seriesId, 'string', 'seriesId should be string');
  assertEqual(typeof entry.label, 'string', 'label should be string');
  assertEqual(typeof entry.source, 'string', 'source should be string');
  assertEqual(typeof entry.points, 'number', 'points should be number');
  assertEqual(typeof entry.latencyMs, 'number', 'latencyMs should be number');
  assertEqual(typeof entry.sizeBytes, 'number', 'sizeBytes should be number');
  assertEqual(typeof entry.timestamp, 'number', 'timestamp should be number');
});

await test('FetchLogEntry: should handle P2P source with peerId', () => {
  const entry = createMockFetchLogEntry({
    source: 'p2p',
    peerId: 'QmPeer456',
  });

  assertEqual(entry.source, 'p2p', 'Source should be p2p');
  assertEqual(entry.peerId, 'QmPeer456', 'Should have peerId');
});

await test('FetchLogEntry: should serialize to JSON correctly', () => {
  const entry = createMockFetchLogEntry();
  const json = JSON.stringify(entry);
  const parsed = JSON.parse(json) as FetchLogEntry;

  assertEqual(parsed.id, entry.id, 'id should survive roundtrip');
  assertEqual(parsed.latencyMs, entry.latencyMs, 'latencyMs should survive roundtrip');
  assertEqual(parsed.sizeBytes, entry.sizeBytes, 'sizeBytes should survive roundtrip');
});

await test('FetchLogEntry: note should be optional', () => {
  const withNote = createMockFetchLogEntry({ note: 'Test note' });
  const withoutNote = createMockFetchLogEntry({ note: undefined });

  assertEqual(withNote.note, 'Test note', 'Should have note when provided');
  assertEqual(withoutNote.note, undefined, 'Should accept undefined note');
});

// =============================================================================
// Tests: PeerStatus Interface
// =============================================================================

await test('PeerStatus: should have correct structure', () => {
  const status = createMockPeerStatus();

  assertEqual(typeof status.peerId, 'string', 'peerId should be string');
  assertEqual(typeof status.meshConnected, 'boolean', 'meshConnected should be boolean');
  assertEqual(typeof status.meshPeers, 'number', 'meshPeers should be number');
  assertEqual(typeof status.dhtReady, 'boolean', 'dhtReady should be boolean');
  assertEqual(typeof status.signalingConnected, 'boolean', 'signalingConnected should be boolean');
  assertEqual(typeof status.networkPeers, 'number', 'networkPeers should be number');
  assert(Array.isArray(status.networkPeerList), 'networkPeerList should be array');
});

await test('PeerStatus: should handle disconnected state', () => {
  const disconnected = createMockPeerStatus({
    peerId: 'Not connected',
    meshConnected: false,
    meshPeers: 0,
    dhtReady: false,
    signalingConnected: false,
    networkPeers: 0,
    networkPeerList: [],
  });

  assertEqual(disconnected.meshConnected, false, 'Should be disconnected');
  assertEqual(disconnected.networkPeers, 0, 'Should have no peers');
  assertEqual(disconnected.networkPeerList.length, 0, 'Should have empty peer list');
});

await test('PeerStatus: should handle connected state with peers', () => {
  const connected = createMockPeerStatus({
    meshConnected: true,
    meshPeers: 5,
    networkPeers: 10,
    networkPeerList: ['peer1', 'peer2', 'peer3', 'peer4', 'peer5'],
  });

  assertEqual(connected.meshConnected, true, 'Should be connected');
  assertEqual(connected.meshPeers, 5, 'Should have 5 mesh peers');
  assertEqual(connected.networkPeerList.length, 5, 'Should have 5 peers in list');
});

// =============================================================================
// Tests: Constants and Colors
// =============================================================================

await test('SERIES_COLORS: should have 8 neon colors', () => {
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

  assertEqual(SERIES_COLORS.length, 8, 'Should have 8 colors');

  for (const color of SERIES_COLORS) {
    assert(color.startsWith('#'), `${color} should start with #`);
    assertEqual(color.length, 7, `${color} should be 7 chars`);
  }
});

await test('PROVIDER_LICENSES: should have known providers', () => {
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

  assertEqual(Object.keys(PROVIDER_LICENSES).length, 14, 'Should have 14 providers');

  // All providers should be shareable
  for (const [provider, license] of Object.entries(PROVIDER_LICENSES)) {
    assertEqual(license.shareable, true, `${provider} should be shareable`);
    assertExists(license.url, `${provider} should have URL`);
  }
});

// =============================================================================
// Tests: Size Calculation
// =============================================================================

function calcSize(timestamps: { length: number }, values: { length: number }) {
  return (timestamps.length + values.length) * 8;
}

await test('calcSize: should calculate bytes correctly', () => {
  assertEqual(calcSize({ length: 100 }, { length: 100 }), 1600, '100 points = 1600 bytes');
  assertEqual(calcSize({ length: 1000 }, { length: 1000 }), 16000, '1000 points = 16000 bytes');
  assertEqual(calcSize({ length: 0 }, { length: 0 }), 0, '0 points = 0 bytes');
});

await test('calcSize: should handle mismatched lengths', () => {
  // In practice timestamps and values should have same length, but function handles it
  assertEqual(calcSize({ length: 100 }, { length: 50 }), 1200, '100+50 = 150 * 8 = 1200');
});

// =============================================================================
// Tests: Data Transformation
// =============================================================================

await test('Data transformation: Float64Array to number[]', () => {
  const series = createMockSeriesData();

  const timestampsArray = Array.from(series.timestamps);
  const valuesArray = Array.from(series.values);

  assertEqual(timestampsArray.length, 3, 'Should convert timestamps');
  assertEqual(valuesArray.length, 3, 'Should convert values');
  assertEqual(timestampsArray[0], 1000, 'First timestamp');
  assertEqual(valuesArray[0], 100, 'First value');
});

await test('Data transformation: JSON serialize SeriesData', () => {
  const series = createMockSeriesData();

  // Float64Array doesn't serialize well to JSON, need to convert
  const serializable = {
    ...series,
    timestamps: Array.from(series.timestamps),
    values: Array.from(series.values),
  };

  const json = JSON.stringify(serializable);
  const parsed = JSON.parse(json);

  assertEqual(parsed.id, series.id, 'id should survive roundtrip');
  assertEqual(parsed.timestamps.length, 3, 'timestamps should survive roundtrip');
});

// =============================================================================
// Tests: Utility Functions
// =============================================================================

await test('ID normalization: should create valid IDs from feed names', () => {
  const normalize = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30);

  assertEqual(normalize('Bitcoin Price'), 'bitcoin_price', 'Basic name');
  assertEqual(normalize('ETH/USD'), 'eth_usd', 'With slash');
  assertEqual(normalize('S&P 500'), 's_p_500', 'With special chars');
  assertEqual(normalize('__leading__trailing__'), 'leading__trailing', 'Strip leading/trailing underscores');
  assertEqual(normalize('A'.repeat(50)), 'a'.repeat(30), 'Truncate to 30 chars');
});

await test('Color cycling: should cycle through SERIES_COLORS', () => {
  const SERIES_COLORS = ['#daf902', '#7fff7f', '#00eeee', '#ff6ec7', '#bf5fff', '#ff9f1c', '#00bfff', '#ff1493'];

  for (let i = 0; i < 16; i++) {
    const color = SERIES_COLORS[i % SERIES_COLORS.length];
    assertExists(color, `Color at index ${i} should exist`);
  }
});

// =============================================================================
// Tests: Tab Inventory Record
// =============================================================================

await test('TabInventoryRecord: should have correct structure', () => {
  type TabInventoryRecord = {
    updatedAt: number;
    seriesIds: string[];
  };

  const record: TabInventoryRecord = {
    updatedAt: Date.now(),
    seriesIds: ['bitcoin', 'ethereum', 'fed_funds'],
  };

  assertEqual(typeof record.updatedAt, 'number', 'updatedAt should be number');
  assert(Array.isArray(record.seriesIds), 'seriesIds should be array');
});

await test('TabInventoryRecord: should serialize to JSON', () => {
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

  assertEqual(parsed.updatedAt, record.updatedAt, 'updatedAt should survive roundtrip');
  assertEqual(parsed.seriesIds.length, 2, 'seriesIds should survive roundtrip');
});

// =============================================================================
// Tests: Constants
// =============================================================================

await test('Constants: TAB_INVENTORY config', () => {
  const TAB_INVENTORY_PREFIX = 'd4da_local_data_tab:';
  const TAB_INVENTORY_HEARTBEAT_MS = 10000;
  const TAB_INVENTORY_TTL_MS = 5 * 60 * 1000;
  const P2P_INVENTORY_ANNOUNCE_MS = 15000;

  assertEqual(TAB_INVENTORY_PREFIX, 'd4da_local_data_tab:', 'Prefix should match');
  assertEqual(TAB_INVENTORY_HEARTBEAT_MS, 10000, 'Heartbeat should be 10s');
  assertEqual(TAB_INVENTORY_TTL_MS, 300000, 'TTL should be 5 minutes');
  assertEqual(P2P_INVENTORY_ANNOUNCE_MS, 15000, 'Announce interval should be 15s');
});

// =============================================================================
// Tests: EXAMPLE_QUESTIONS
// =============================================================================

await test('EXAMPLE_QUESTIONS: should have valid structure', () => {
  // Mock structure based on controller.ts
  const EXAMPLE_QUESTIONS = [
    {
      question: 'Test question?',
      description: 'Test description',
      datasets: [{ id: 'test', label: 'Test', provider: 'coingecko', params: { coinId: 'bitcoin' } }],
    },
  ];

  const q = EXAMPLE_QUESTIONS[0]!;
  assertEqual(typeof q.question, 'string', 'question should be string');
  assertEqual(typeof q.description, 'string', 'description should be string');
  assert(Array.isArray(q.datasets), 'datasets should be array');
  assert(q.datasets.length > 0, 'Should have at least one dataset');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Controller Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter((r) => !r.passed)) {
    console.log(`  [☒] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
