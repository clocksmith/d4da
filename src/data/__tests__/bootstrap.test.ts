/**
 * Bootstrap Data Module Unit Tests
 *
 * Tests for the bootstrap feed creation and registry functions:
 * - Feed metadata creation functions
 * - Bootstrap feed registry (getBootstrapFeeds)
 * - Feed lookup utilities (getBootstrapFeedByName, getBootstrapFeedsByCategory)
 * - Origin-only CID detection (isOriginOnly)
 */

import {
  BOOTSTRAP_ADDRESS,
  ORIGIN_ONLY_CID,
  PLACEHOLDER_CID,
  isOriginOnly,
  getBootstrapFeeds,
  getBootstrapFeedByName,
  getBootstrapFeedsByCategory,
  createBitcoinFeed,
  createGoldFeed,
  createGSCPIFeed,
  createFedFundsRateFeed,
  createCPIFeed,
  createUnemploymentRateFeed,
  createEthereumFeed,
  createSolanaFeed,
  createNYCWeatherFeed,
  createLAWeatherFeed,
  createChicagoWeatherFeed,
  createLondonWeatherFeed,
  createTokyoWeatherFeed,
  createCardanoFeed,
  createDogecoinFeed,
  createBitcoinInterestFeed,
  createAIInterestFeed,
  createBitcoinDevFeed,
  createEthereumDevFeed,
  createManifoldFedRatesFeed,
  createManifoldAIFeed,
  createManifoldElectionsFeed,
  createPolymarketElectionsFeed,
  createPolymarketCryptoFeed,
  createPolymarketGeopoliticalFeed,
  createCDCFluViewFeed,
  createCDCCovidFeed,
  createCDCMortalityFeed,
  createUSGSEarthquakesFeed,
  createUSGSDailyQuakesFeed,
  createEPAAQINYCFeed,
  createEPAAQILAFeed,
  createBLSUnemploymentFeed,
  createBLSNonfarmFeed,
  createNOAAHeatingDaysFeed,
  createNOAACoolingDaysFeed,
  createWorldBankGDPFeed,
  createWorldBankChinaGDPFeed,
  createWorldBankInflationFeed,
} from '../bootstrap';
import type { FeedMetadata } from '../../catalog/types';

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

function assertIncludes(str: string, substr: string, message: string): void {
  if (!str.includes(substr)) {
    throw new Error(`${message}: "${str}" does not include "${substr}"`);
  }
}

function assertGreaterThan(actual: number, expected: number, message: string): void {
  if (actual <= expected) {
    throw new Error(`${message}: expected ${actual} > ${expected}`);
  }
}

function assertArrayIncludes<T>(arr: T[], item: T, message: string): void {
  if (!arr.includes(item)) {
    throw new Error(`${message}: array does not include ${JSON.stringify(item)}`);
  }
}

/**
 * Validate common feed metadata structure.
 */
function validateFeedMetadata(feed: FeedMetadata, expectedCategory: string): void {
  assertExists(feed.id, 'Feed should have id');
  assertExists(feed.name, 'Feed should have name');
  assertExists(feed.description, 'Feed should have description');
  assertEqual(feed.category, expectedCategory, 'Feed category should match');
  assertExists(feed.cid, 'Feed should have cid');
  assertEqual(feed.contributor.address, BOOTSTRAP_ADDRESS, 'Feed should have bootstrap address');
  assert(Array.isArray(feed.tags), 'Feed should have tags array');
  assertGreaterThan(feed.tags.length, 0, 'Feed should have at least one tag');
  assertExists(feed.unit, 'Feed should have unit');
  assertExists(feed.coverage, 'Feed should have coverage');
  assertExists(feed.coverage.start, 'Feed should have coverage start');
  assertExists(feed.coverage.end, 'Feed should have coverage end');
  assertExists(feed.coverage.frequency, 'Feed should have coverage frequency');
  assertExists(feed.source, 'Feed should have source');
  assertExists(feed.source.provider, 'Feed should have source provider');
  assertExists(feed.license, 'Feed should have license');
  assertExists(feed.license.type, 'Feed should have license type');
  assertExists(feed.pricing, 'Feed should have pricing');
}

// =============================================================================
// Tests: Constants
// =============================================================================

await test('BOOTSTRAP_ADDRESS: should be valid address', () => {
  assertExists(BOOTSTRAP_ADDRESS, 'Bootstrap address should exist');
  assertIncludes(BOOTSTRAP_ADDRESS, '0x', 'Bootstrap address should start with 0x');
  assertEqual(BOOTSTRAP_ADDRESS.length, 42, 'Bootstrap address should be 42 characters');
});

await test('ORIGIN_ONLY_CID: should be valid placeholder', () => {
  assertExists(ORIGIN_ONLY_CID, 'Origin-only CID should exist');
  assertIncludes(ORIGIN_ONLY_CID, 'origin:', 'Origin-only CID should have origin prefix');
});

await test('PLACEHOLDER_CID: should equal ORIGIN_ONLY_CID', () => {
  assertEqual(PLACEHOLDER_CID, ORIGIN_ONLY_CID, 'Placeholder CID should equal origin-only CID');
});

// =============================================================================
// Tests: isOriginOnly Function
// =============================================================================

await test('isOriginOnly: should return true for ORIGIN_ONLY_CID', () => {
  assertEqual(isOriginOnly(ORIGIN_ONLY_CID), true, 'Should detect origin-only CID');
});

await test('isOriginOnly: should return true for strings starting with origin:', () => {
  assertEqual(isOriginOnly('origin:custom'), true, 'Should detect origin prefix');
  assertEqual(isOriginOnly('origin:another-source'), true, 'Should detect origin prefix');
});

await test('isOriginOnly: should return false for regular CIDs', () => {
  assertEqual(isOriginOnly('Qm1234567890abcdef'), false, 'Should not detect regular CID');
  assertEqual(isOriginOnly('bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'), false, 'Should not detect IPFS CID');
});

await test('isOriginOnly: should return false for empty string', () => {
  assertEqual(isOriginOnly(''), false, 'Should not detect empty string');
});

// =============================================================================
// Tests: Crisis Alpha Feed Creators
// =============================================================================

await test('createBitcoinFeed: should create valid Bitcoin feed', () => {
  const feed = createBitcoinFeed();
  validateFeedMetadata(feed, 'crypto');
  assertIncludes(feed.name, 'Bitcoin', 'Name should include Bitcoin');
  assertArrayIncludes(feed.tags, 'bitcoin', 'Tags should include bitcoin');
  assertArrayIncludes(feed.tags, 'btc', 'Tags should include btc');
  assertEqual(feed.unit, 'USD', 'Unit should be USD');
  assertIncludes(feed.source.provider!, 'Coinbase', 'Provider should be Coinbase');
});

await test('createGoldFeed: should create valid Gold feed', () => {
  const feed = createGoldFeed();
  validateFeedMetadata(feed, 'commodities');
  assertIncludes(feed.name, 'Gold', 'Name should include Gold');
  assertArrayIncludes(feed.tags, 'gold', 'Tags should include gold');
  assertEqual(feed.unit, 'USD', 'Unit should be USD');
});

await test('createGSCPIFeed: should create valid GSCPI feed', () => {
  const feed = createGSCPIFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'GSCPI', 'Name should include GSCPI');
  assertArrayIncludes(feed.tags, 'supply-chain', 'Tags should include supply-chain');
  assertEqual(feed.unit, 'index', 'Unit should be index');
  assertEqual(feed.license.type, 'public_domain', 'License should be public domain');
});

// =============================================================================
// Tests: FRED Economic Data Feed Creators
// =============================================================================

await test('createFedFundsRateFeed: should create valid Fed Funds feed', () => {
  const feed = createFedFundsRateFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'Federal Funds', 'Name should include Federal Funds');
  assertEqual(feed.unit, 'percent', 'Unit should be percent');
  assertEqual(feed.license.type, 'public_domain', 'License should be public domain');
});

await test('createCPIFeed: should create valid CPI feed', () => {
  const feed = createCPIFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'CPI', 'Name should include CPI');
  assertEqual(feed.unit, 'index', 'Unit should be index');
});

await test('createUnemploymentRateFeed: should create valid unemployment feed', () => {
  const feed = createUnemploymentRateFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'Unemployment', 'Name should include Unemployment');
  assertEqual(feed.unit, 'percent', 'Unit should be percent');
});

// =============================================================================
// Tests: Crypto Feed Creators
// =============================================================================

await test('createEthereumFeed: should create valid Ethereum feed', () => {
  const feed = createEthereumFeed();
  validateFeedMetadata(feed, 'crypto');
  assertIncludes(feed.name, 'Ethereum', 'Name should include Ethereum');
  assertArrayIncludes(feed.tags, 'eth', 'Tags should include eth');
});

await test('createSolanaFeed: should create valid Solana feed', () => {
  const feed = createSolanaFeed();
  validateFeedMetadata(feed, 'crypto');
  assertIncludes(feed.name, 'Solana', 'Name should include Solana');
  assertArrayIncludes(feed.tags, 'sol', 'Tags should include sol');
});

await test('createCardanoFeed: should create valid Cardano feed', () => {
  const feed = createCardanoFeed();
  validateFeedMetadata(feed, 'crypto');
  assertIncludes(feed.name, 'Cardano', 'Name should include Cardano');
  assertArrayIncludes(feed.tags, 'ada', 'Tags should include ada');
});

await test('createDogecoinFeed: should create valid Dogecoin feed', () => {
  const feed = createDogecoinFeed();
  validateFeedMetadata(feed, 'crypto');
  assertIncludes(feed.name, 'Dogecoin', 'Name should include Dogecoin');
  assertArrayIncludes(feed.tags, 'doge', 'Tags should include doge');
});

// =============================================================================
// Tests: Weather Feed Creators
// =============================================================================

await test('createNYCWeatherFeed: should create valid NYC weather feed', () => {
  const feed = createNYCWeatherFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'NYC', 'Name should include NYC');
  assertEqual(feed.unit, 'fahrenheit', 'Unit should be fahrenheit');
  assertEqual(feed.license.type, 'public_domain', 'License should be public domain');
});

await test('createLAWeatherFeed: should create valid LA weather feed', () => {
  const feed = createLAWeatherFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'LA', 'Name should include LA');
});

await test('createChicagoWeatherFeed: should create valid Chicago weather feed', () => {
  const feed = createChicagoWeatherFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'Chicago', 'Name should include Chicago');
});

await test('createLondonWeatherFeed: should create valid London weather feed', () => {
  const feed = createLondonWeatherFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'London', 'Name should include London');
  assertEqual(feed.unit, 'celsius', 'Unit should be celsius');
  assertEqual(feed.license.type, 'cc_by', 'License should be CC BY');
});

await test('createTokyoWeatherFeed: should create valid Tokyo weather feed', () => {
  const feed = createTokyoWeatherFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'Tokyo', 'Name should include Tokyo');
  assertEqual(feed.unit, 'celsius', 'Unit should be celsius');
});

// =============================================================================
// Tests: Social/Interest Feed Creators
// =============================================================================

await test('createBitcoinInterestFeed: should create valid Bitcoin interest feed', () => {
  const feed = createBitcoinInterestFeed();
  validateFeedMetadata(feed, 'social');
  assertIncludes(feed.name, 'Bitcoin', 'Name should include Bitcoin');
  assertIncludes(feed.name, 'Wikipedia', 'Name should include Wikipedia');
  assertEqual(feed.unit, 'views', 'Unit should be views');
  assertEqual(feed.license.type, 'cc0', 'License should be CC0');
});

await test('createAIInterestFeed: should create valid AI interest feed', () => {
  const feed = createAIInterestFeed();
  validateFeedMetadata(feed, 'social');
  assertIncludes(feed.name, 'AI', 'Name should include AI');
});

await test('createBitcoinDevFeed: should create valid Bitcoin dev feed', () => {
  const feed = createBitcoinDevFeed();
  validateFeedMetadata(feed, 'social');
  assertIncludes(feed.name, 'Bitcoin', 'Name should include Bitcoin');
  assertIncludes(feed.name, 'GitHub', 'Name should include GitHub');
  assertEqual(feed.unit, 'commits', 'Unit should be commits');
});

await test('createEthereumDevFeed: should create valid Ethereum dev feed', () => {
  const feed = createEthereumDevFeed();
  validateFeedMetadata(feed, 'social');
  assertIncludes(feed.name, 'Ethereum', 'Name should include Ethereum');
});

// =============================================================================
// Tests: Prediction Market Feed Creators
// =============================================================================

await test('createManifoldFedRatesFeed: should create valid Manifold Fed rates feed', () => {
  const feed = createManifoldFedRatesFeed();
  validateFeedMetadata(feed, 'custom');
  assertIncludes(feed.name, 'Manifold', 'Name should include Manifold');
  assertEqual(feed.unit, 'probability', 'Unit should be probability');
  assertEqual(feed.license.type, 'cc0', 'License should be CC0');
});

await test('createManifoldAIFeed: should create valid Manifold AI feed', () => {
  const feed = createManifoldAIFeed();
  validateFeedMetadata(feed, 'custom');
  assertArrayIncludes(feed.tags, 'ai', 'Tags should include ai');
});

await test('createManifoldElectionsFeed: should create valid Manifold elections feed', () => {
  const feed = createManifoldElectionsFeed();
  validateFeedMetadata(feed, 'custom');
  assertArrayIncludes(feed.tags, 'elections', 'Tags should include elections');
});

await test('createPolymarketElectionsFeed: should create valid Polymarket elections feed', () => {
  const feed = createPolymarketElectionsFeed();
  validateFeedMetadata(feed, 'custom');
  assertIncludes(feed.name, 'Polymarket', 'Name should include Polymarket');
  assertEqual(feed.license.type, 'api_tos', 'License should be API TOS');
});

await test('createPolymarketCryptoFeed: should create valid Polymarket crypto feed', () => {
  const feed = createPolymarketCryptoFeed();
  validateFeedMetadata(feed, 'custom');
  assertArrayIncludes(feed.tags, 'crypto', 'Tags should include crypto');
});

await test('createPolymarketGeopoliticalFeed: should create valid Polymarket geopolitical feed', () => {
  const feed = createPolymarketGeopoliticalFeed();
  validateFeedMetadata(feed, 'custom');
  assertArrayIncludes(feed.tags, 'geopolitics', 'Tags should include geopolitics');
});

// =============================================================================
// Tests: Health Data Feed Creators
// =============================================================================

await test('createCDCFluViewFeed: should create valid CDC FluView feed', () => {
  const feed = createCDCFluViewFeed();
  validateFeedMetadata(feed, 'health');
  assertIncludes(feed.name, 'FluView', 'Name should include FluView');
  assertEqual(feed.unit, 'percent', 'Unit should be percent');
  assertEqual(feed.license.type, 'public_domain', 'License should be public domain');
});

await test('createCDCCovidFeed: should create valid CDC COVID feed', () => {
  const feed = createCDCCovidFeed();
  validateFeedMetadata(feed, 'health');
  assertIncludes(feed.name, 'COVID', 'Name should include COVID');
  assertEqual(feed.unit, 'cases', 'Unit should be cases');
});

await test('createCDCMortalityFeed: should create valid CDC mortality feed', () => {
  const feed = createCDCMortalityFeed();
  validateFeedMetadata(feed, 'health');
  assertEqual(feed.unit, 'deaths', 'Unit should be deaths');
});

// =============================================================================
// Tests: Geophysical Data Feed Creators
// =============================================================================

await test('createUSGSEarthquakesFeed: should create valid USGS earthquakes feed', () => {
  const feed = createUSGSEarthquakesFeed();
  validateFeedMetadata(feed, 'custom');
  assertIncludes(feed.name, 'USGS', 'Name should include USGS');
  assertEqual(feed.unit, 'magnitude', 'Unit should be magnitude');
  assertEqual(feed.license.type, 'public_domain', 'License should be public domain');
});

await test('createUSGSDailyQuakesFeed: should create valid USGS daily quakes feed', () => {
  const feed = createUSGSDailyQuakesFeed();
  validateFeedMetadata(feed, 'custom');
  assertEqual(feed.unit, 'count', 'Unit should be count');
});

await test('createEPAAQINYCFeed: should create valid EPA AQI NYC feed', () => {
  const feed = createEPAAQINYCFeed();
  validateFeedMetadata(feed, 'custom');
  assertIncludes(feed.name, 'NYC', 'Name should include NYC');
  assertEqual(feed.unit, 'aqi', 'Unit should be aqi');
});

await test('createEPAAQILAFeed: should create valid EPA AQI LA feed', () => {
  const feed = createEPAAQILAFeed();
  validateFeedMetadata(feed, 'custom');
  assertIncludes(feed.name, 'LA', 'Name should include LA');
});

// =============================================================================
// Tests: Employment Data Feed Creators
// =============================================================================

await test('createBLSUnemploymentFeed: should create valid BLS unemployment feed', () => {
  const feed = createBLSUnemploymentFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'BLS', 'Name should include BLS');
  assertEqual(feed.unit, 'percent', 'Unit should be percent');
});

await test('createBLSNonfarmFeed: should create valid BLS nonfarm feed', () => {
  const feed = createBLSNonfarmFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'Nonfarm', 'Name should include Nonfarm');
  assertEqual(feed.unit, 'thousands', 'Unit should be thousands');
});

// =============================================================================
// Tests: Climate Data Feed Creators
// =============================================================================

await test('createNOAAHeatingDaysFeed: should create valid NOAA heating days feed', () => {
  const feed = createNOAAHeatingDaysFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'Heating', 'Name should include Heating');
  assertEqual(feed.unit, 'degree-days', 'Unit should be degree-days');
});

await test('createNOAACoolingDaysFeed: should create valid NOAA cooling days feed', () => {
  const feed = createNOAACoolingDaysFeed();
  validateFeedMetadata(feed, 'weather');
  assertIncludes(feed.name, 'Cooling', 'Name should include Cooling');
});

// =============================================================================
// Tests: World Bank Data Feed Creators
// =============================================================================

await test('createWorldBankGDPFeed: should create valid World Bank GDP feed', () => {
  const feed = createWorldBankGDPFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'World Bank', 'Name should include World Bank');
  assertEqual(feed.unit, 'USD', 'Unit should be USD');
  assertEqual(feed.license.type, 'cc_by', 'License should be CC BY');
});

await test('createWorldBankChinaGDPFeed: should create valid World Bank China GDP feed', () => {
  const feed = createWorldBankChinaGDPFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'China', 'Name should include China');
  assertEqual(feed.unit, 'percent', 'Unit should be percent');
});

await test('createWorldBankInflationFeed: should create valid World Bank inflation feed', () => {
  const feed = createWorldBankInflationFeed();
  validateFeedMetadata(feed, 'macro');
  assertIncludes(feed.name, 'Inflation', 'Name should include Inflation');
});

// =============================================================================
// Tests: Bootstrap Feed Registry
// =============================================================================

await test('getBootstrapFeeds: should return all bootstrap feeds', () => {
  const feeds = getBootstrapFeeds();
  assert(Array.isArray(feeds), 'Should return array');
  assertGreaterThan(feeds.length, 30, 'Should have at least 30 feeds');

  // All feeds should be valid
  for (const feed of feeds) {
    assertExists(feed.id, 'Each feed should have id');
    assertExists(feed.name, 'Each feed should have name');
    assertExists(feed.category, 'Each feed should have category');
  }
});

await test('getBootstrapFeeds: should include crypto feeds', () => {
  const feeds = getBootstrapFeeds();
  const cryptoFeeds = feeds.filter(f => f.category === 'crypto');
  assertGreaterThan(cryptoFeeds.length, 0, 'Should have crypto feeds');
});

await test('getBootstrapFeeds: should include macro feeds', () => {
  const feeds = getBootstrapFeeds();
  const macroFeeds = feeds.filter(f => f.category === 'macro');
  assertGreaterThan(macroFeeds.length, 0, 'Should have macro feeds');
});

await test('getBootstrapFeeds: should include weather feeds', () => {
  const feeds = getBootstrapFeeds();
  const weatherFeeds = feeds.filter(f => f.category === 'weather');
  assertGreaterThan(weatherFeeds.length, 0, 'Should have weather feeds');
});

await test('getBootstrapFeeds: all feeds should have origin-only CID', () => {
  const feeds = getBootstrapFeeds();
  for (const feed of feeds) {
    assertEqual(isOriginOnly(feed.cid), true, `Feed ${feed.name} should have origin-only CID`);
  }
});

await test('getBootstrapFeeds: all feeds should have redistribution allowed', () => {
  const feeds = getBootstrapFeeds();
  for (const feed of feeds) {
    assertEqual(feed.license.redistributionAllowed, true, `Feed ${feed.name} should allow redistribution`);
  }
});

// =============================================================================
// Tests: getBootstrapFeedByName
// =============================================================================

await test('getBootstrapFeedByName: should find Bitcoin feed', () => {
  const feed = getBootstrapFeedByName('bitcoin');
  assertExists(feed, 'Should find Bitcoin feed');
  assertIncludes(feed!.name.toLowerCase(), 'bitcoin', 'Name should include bitcoin');
});

await test('getBootstrapFeedByName: should be case insensitive', () => {
  const feed1 = getBootstrapFeedByName('BITCOIN');
  const feed2 = getBootstrapFeedByName('Bitcoin');
  const feed3 = getBootstrapFeedByName('bitcoin');

  assertExists(feed1, 'Should find with uppercase');
  assertExists(feed2, 'Should find with mixed case');
  assertExists(feed3, 'Should find with lowercase');
});

await test('getBootstrapFeedByName: should return undefined for unknown feed', () => {
  const feed = getBootstrapFeedByName('nonexistent-feed-xyz-123');
  assertEqual(feed, undefined, 'Should return undefined for unknown feed');
});

await test('getBootstrapFeedByName: should find partial matches', () => {
  const feed = getBootstrapFeedByName('Fed Funds');
  assertExists(feed, 'Should find Fed Funds feed');
});

// =============================================================================
// Tests: getBootstrapFeedsByCategory
// =============================================================================

await test('getBootstrapFeedsByCategory: should return crypto feeds', () => {
  const feeds = getBootstrapFeedsByCategory('crypto');
  assert(Array.isArray(feeds), 'Should return array');
  assertGreaterThan(feeds.length, 0, 'Should have crypto feeds');

  for (const feed of feeds) {
    assertEqual(feed.category, 'crypto', 'All feeds should be crypto category');
  }
});

await test('getBootstrapFeedsByCategory: should return macro feeds', () => {
  const feeds = getBootstrapFeedsByCategory('macro');
  assertGreaterThan(feeds.length, 0, 'Should have macro feeds');

  for (const feed of feeds) {
    assertEqual(feed.category, 'macro', 'All feeds should be macro category');
  }
});

await test('getBootstrapFeedsByCategory: should return weather feeds', () => {
  const feeds = getBootstrapFeedsByCategory('weather');
  assertGreaterThan(feeds.length, 0, 'Should have weather feeds');
});

await test('getBootstrapFeedsByCategory: should return health feeds', () => {
  const feeds = getBootstrapFeedsByCategory('health');
  assertGreaterThan(feeds.length, 0, 'Should have health feeds');
});

await test('getBootstrapFeedsByCategory: should return empty array for unknown category', () => {
  const feeds = getBootstrapFeedsByCategory('nonexistent' as FeedMetadata['category']);
  assert(Array.isArray(feeds), 'Should return array');
  assertEqual(feeds.length, 0, 'Should be empty for unknown category');
});

// =============================================================================
// Tests: Feed Metadata Quality
// =============================================================================

await test('All feeds should have valid coverage dates', () => {
  const feeds = getBootstrapFeeds();
  const now = Date.now();

  for (const feed of feeds) {
    assertGreaterThan(feed.coverage.start, 0, `${feed.name} should have valid start date`);
    assertGreaterThan(feed.coverage.end, feed.coverage.start, `${feed.name} end should be after start`);
    // End date should be recent (within last year or at now)
    assert(feed.coverage.end <= now + 86400000, `${feed.name} end should not be in future`);
  }
});

await test('All feeds should have valid source URLs', () => {
  const feeds = getBootstrapFeeds();

  for (const feed of feeds) {
    assertExists(feed.source.url, `${feed.name} should have source URL`);
    assert(
      feed.source.url!.startsWith('http://') || feed.source.url!.startsWith('https://'),
      `${feed.name} source URL should be valid HTTP(S) URL`
    );
  }
});

await test('All feeds should have unique IDs', () => {
  const feeds = getBootstrapFeeds();
  const ids = feeds.map(f => f.id);
  const uniqueIds = new Set(ids);

  assertEqual(uniqueIds.size, ids.length, 'All feed IDs should be unique');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Bootstrap Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  [x] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
