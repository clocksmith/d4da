/**
 * Bootstrap Data Module Unit Tests
 *
 * Tests for the bootstrap feed creation and registry functions:
 * - Feed metadata creation functions
 * - Bootstrap feed registry (getBootstrapFeeds)
 * - Feed lookup utilities (getBootstrapFeedByName, getBootstrapFeedsByCategory)
 * - Origin-only CID detection (isOriginOnly)
 */

import { describe, it, expect } from 'vitest';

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
// Helper Functions
// =============================================================================

/**
 * Validate common feed metadata structure.
 */
function validateFeedMetadata(feed: FeedMetadata, expectedCategory: string): void {
  expect(feed.id).toBeDefined();
  expect(feed.name).toBeDefined();
  expect(feed.description).toBeDefined();
  expect(feed.category).toBe(expectedCategory);
  expect(feed.cid).toBeDefined();
  expect(feed.contributor.address).toBe(BOOTSTRAP_ADDRESS);
  expect(Array.isArray(feed.tags)).toBe(true);
  expect(feed.tags.length).toBeGreaterThan(0);
  expect(feed.unit).toBeDefined();
  expect(feed.coverage).toBeDefined();
  expect(feed.coverage.start).toBeDefined();
  expect(feed.coverage.end).toBeDefined();
  expect(feed.coverage.frequency).toBeDefined();
  expect(feed.source).toBeDefined();
  expect(feed.source.provider).toBeDefined();
  expect(feed.license).toBeDefined();
  expect(feed.license.type).toBeDefined();
  expect(feed.pricing).toBeDefined();
}

// =============================================================================
// Constants
// =============================================================================

describe('Constants', () => {
  it('BOOTSTRAP_ADDRESS: should be valid address', () => {
    expect(BOOTSTRAP_ADDRESS).toBeDefined();
    expect(BOOTSTRAP_ADDRESS).toContain('0x');
    expect(BOOTSTRAP_ADDRESS.length).toBe(42);
  });

  it('ORIGIN_ONLY_CID: should be valid placeholder', () => {
    expect(ORIGIN_ONLY_CID).toBeDefined();
    expect(ORIGIN_ONLY_CID).toContain('origin:');
  });

  it('PLACEHOLDER_CID: should equal ORIGIN_ONLY_CID', () => {
    expect(PLACEHOLDER_CID).toBe(ORIGIN_ONLY_CID);
  });
});

// =============================================================================
// isOriginOnly Function
// =============================================================================

describe('isOriginOnly', () => {
  it('should return true for ORIGIN_ONLY_CID', () => {
    expect(isOriginOnly(ORIGIN_ONLY_CID)).toBe(true);
  });

  it('should return true for strings starting with origin:', () => {
    expect(isOriginOnly('origin:custom')).toBe(true);
    expect(isOriginOnly('origin:another-source')).toBe(true);
  });

  it('should return false for regular CIDs', () => {
    expect(isOriginOnly('Qm1234567890abcdef')).toBe(false);
    expect(isOriginOnly('bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi')).toBe(false);
  });

  it('should return false for empty string', () => {
    expect(isOriginOnly('')).toBe(false);
  });
});

// =============================================================================
// Crisis Alpha Feed Creators
// =============================================================================

describe('Crisis Alpha Feed Creators', () => {
  it('createBitcoinFeed: should create valid Bitcoin feed', () => {
    const feed = createBitcoinFeed();
    validateFeedMetadata(feed, 'crypto');
    expect(feed.name).toContain('Bitcoin');
    expect(feed.tags).toContain('bitcoin');
    expect(feed.tags).toContain('btc');
    expect(feed.unit).toBe('USD');
    expect(feed.source.provider!).toContain('Coinbase');
  });

  it('createGoldFeed: should create valid Gold feed', () => {
    const feed = createGoldFeed();
    validateFeedMetadata(feed, 'commodities');
    expect(feed.name).toContain('Gold');
    expect(feed.tags).toContain('gold');
    expect(feed.unit).toBe('USD');
  });

  it('createGSCPIFeed: should create valid GSCPI feed', () => {
    const feed = createGSCPIFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('Supply Chain');
    expect(feed.tags).toContain('supply-chain');
    expect(feed.unit).toBe('index');
    expect(feed.license.type).toBe('public_domain');
  });
});

// =============================================================================
// FRED Economic Data Feed Creators
// =============================================================================

describe('FRED Economic Data Feed Creators', () => {
  it('createFedFundsRateFeed: should create valid Fed Funds feed', () => {
    const feed = createFedFundsRateFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('Federal Funds');
    expect(feed.unit).toBe('percent');
    expect(feed.license.type).toBe('public_domain');
  });

  it('createCPIFeed: should create valid CPI feed', () => {
    const feed = createCPIFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('Consumer Price Index');
    expect(feed.unit).toBe('index');
  });

  it('createUnemploymentRateFeed: should create valid unemployment feed', () => {
    const feed = createUnemploymentRateFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('Unemployment');
    expect(feed.unit).toBe('percent');
  });
});

// =============================================================================
// Crypto Feed Creators
// =============================================================================

describe('Crypto Feed Creators', () => {
  it('createEthereumFeed: should create valid Ethereum feed', () => {
    const feed = createEthereumFeed();
    validateFeedMetadata(feed, 'crypto');
    expect(feed.name).toContain('Ethereum');
    expect(feed.tags).toContain('eth');
  });

  it('createSolanaFeed: should create valid Solana feed', () => {
    const feed = createSolanaFeed();
    validateFeedMetadata(feed, 'crypto');
    expect(feed.name).toContain('Solana');
    expect(feed.tags).toContain('sol');
  });

  it('createCardanoFeed: should create valid Cardano feed', () => {
    const feed = createCardanoFeed();
    validateFeedMetadata(feed, 'crypto');
    expect(feed.name).toContain('Cardano');
    expect(feed.tags).toContain('ada');
  });

  it('createDogecoinFeed: should create valid Dogecoin feed', () => {
    const feed = createDogecoinFeed();
    validateFeedMetadata(feed, 'crypto');
    expect(feed.name).toContain('Dogecoin');
    expect(feed.tags).toContain('doge');
  });
});

// =============================================================================
// Weather Feed Creators
// =============================================================================

describe('Weather Feed Creators', () => {
  it('createNYCWeatherFeed: should create valid NYC weather feed', () => {
    const feed = createNYCWeatherFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('NYC');
    expect(feed.unit).toBe('fahrenheit');
    expect(feed.license.type).toBe('public_domain');
  });

  it('createLAWeatherFeed: should create valid LA weather feed', () => {
    const feed = createLAWeatherFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('LA');
  });

  it('createChicagoWeatherFeed: should create valid Chicago weather feed', () => {
    const feed = createChicagoWeatherFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('Chicago');
  });

  it('createLondonWeatherFeed: should create valid London weather feed', () => {
    const feed = createLondonWeatherFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('London');
    expect(feed.unit).toBe('celsius');
    expect(feed.license.type).toBe('cc_by');
  });

  it('createTokyoWeatherFeed: should create valid Tokyo weather feed', () => {
    const feed = createTokyoWeatherFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('Tokyo');
    expect(feed.unit).toBe('celsius');
  });
});

// =============================================================================
// Social/Interest Feed Creators
// =============================================================================

describe('Social/Interest Feed Creators', () => {
  it('createBitcoinInterestFeed: should create valid Bitcoin interest feed', () => {
    const feed = createBitcoinInterestFeed();
    validateFeedMetadata(feed, 'social');
    expect(feed.name).toContain('Bitcoin');
    expect(feed.name).toContain('Wikipedia');
    expect(feed.unit).toBe('views');
    expect(feed.license.type).toBe('cc0');
  });

  it('createAIInterestFeed: should create valid AI interest feed', () => {
    const feed = createAIInterestFeed();
    validateFeedMetadata(feed, 'social');
    expect(feed.name).toContain('AI');
  });

  it('createBitcoinDevFeed: should create valid Bitcoin dev feed', () => {
    const feed = createBitcoinDevFeed();
    validateFeedMetadata(feed, 'social');
    expect(feed.name).toContain('Bitcoin');
    expect(feed.name).toContain('GitHub');
    expect(feed.unit).toBe('commits');
  });

  it('createEthereumDevFeed: should create valid Ethereum dev feed', () => {
    const feed = createEthereumDevFeed();
    validateFeedMetadata(feed, 'social');
    expect(feed.name).toContain('Ethereum');
  });
});

// =============================================================================
// Prediction Market Feed Creators
// =============================================================================

describe('Prediction Market Feed Creators', () => {
  it('createManifoldFedRatesFeed: should create valid Manifold Fed rates feed', () => {
    const feed = createManifoldFedRatesFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.name).toContain('Manifold');
    expect(feed.unit).toBe('probability');
    expect(feed.license.type).toBe('cc0');
  });

  it('createManifoldAIFeed: should create valid Manifold AI feed', () => {
    const feed = createManifoldAIFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.tags).toContain('ai');
  });

  it('createManifoldElectionsFeed: should create valid Manifold elections feed', () => {
    const feed = createManifoldElectionsFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.tags).toContain('elections');
  });

  it('createPolymarketElectionsFeed: should create valid Polymarket elections feed', () => {
    const feed = createPolymarketElectionsFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.name).toContain('Polymarket');
    expect(feed.license.type).toBe('api_tos');
  });

  it('createPolymarketCryptoFeed: should create valid Polymarket crypto feed', () => {
    const feed = createPolymarketCryptoFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.tags).toContain('crypto');
  });

  it('createPolymarketGeopoliticalFeed: should create valid Polymarket geopolitical feed', () => {
    const feed = createPolymarketGeopoliticalFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.tags).toContain('geopolitics');
  });
});

// =============================================================================
// Health Data Feed Creators
// =============================================================================

describe('Health Data Feed Creators', () => {
  it('createCDCFluViewFeed: should create valid CDC FluView feed', () => {
    const feed = createCDCFluViewFeed();
    validateFeedMetadata(feed, 'health');
    expect(feed.name).toContain('FluView');
    expect(feed.unit).toBe('percent');
    expect(feed.license.type).toBe('public_domain');
  });

  it('createCDCCovidFeed: should create valid CDC COVID feed', () => {
    const feed = createCDCCovidFeed();
    validateFeedMetadata(feed, 'health');
    expect(feed.name).toContain('COVID');
    expect(feed.unit).toBe('cases');
  });

  it('createCDCMortalityFeed: should create valid CDC mortality feed', () => {
    const feed = createCDCMortalityFeed();
    validateFeedMetadata(feed, 'health');
    expect(feed.unit).toBe('deaths');
  });
});

// =============================================================================
// Geophysical Data Feed Creators
// =============================================================================

describe('Geophysical Data Feed Creators', () => {
  it('createUSGSEarthquakesFeed: should create valid USGS earthquakes feed', () => {
    const feed = createUSGSEarthquakesFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.name).toContain('USGS');
    expect(feed.unit).toBe('magnitude');
    expect(feed.license.type).toBe('public_domain');
  });

  it('createUSGSDailyQuakesFeed: should create valid USGS daily quakes feed', () => {
    const feed = createUSGSDailyQuakesFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.unit).toBe('count');
  });

  it('createEPAAQINYCFeed: should create valid EPA AQI NYC feed', () => {
    const feed = createEPAAQINYCFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.name).toContain('NYC');
    expect(feed.unit).toBe('aqi');
  });

  it('createEPAAQILAFeed: should create valid EPA AQI LA feed', () => {
    const feed = createEPAAQILAFeed();
    validateFeedMetadata(feed, 'custom');
    expect(feed.name).toContain('LA');
  });
});

// =============================================================================
// Employment Data Feed Creators
// =============================================================================

describe('Employment Data Feed Creators', () => {
  it('createBLSUnemploymentFeed: should create valid BLS unemployment feed', () => {
    const feed = createBLSUnemploymentFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('BLS');
    expect(feed.unit).toBe('percent');
  });

  it('createBLSNonfarmFeed: should create valid BLS nonfarm feed', () => {
    const feed = createBLSNonfarmFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('Nonfarm');
    expect(feed.unit).toBe('thousands');
  });
});

// =============================================================================
// Climate Data Feed Creators
// =============================================================================

describe('Climate Data Feed Creators', () => {
  it('createNOAAHeatingDaysFeed: should create valid NOAA heating days feed', () => {
    const feed = createNOAAHeatingDaysFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('Heating');
    expect(feed.unit).toBe('degree-days');
  });

  it('createNOAACoolingDaysFeed: should create valid NOAA cooling days feed', () => {
    const feed = createNOAACoolingDaysFeed();
    validateFeedMetadata(feed, 'weather');
    expect(feed.name).toContain('Cooling');
  });
});

// =============================================================================
// World Bank Data Feed Creators
// =============================================================================

describe('World Bank Data Feed Creators', () => {
  it('createWorldBankGDPFeed: should create valid World Bank GDP feed', () => {
    const feed = createWorldBankGDPFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('World Bank');
    expect(feed.unit).toBe('USD');
    expect(feed.license.type).toBe('cc_by');
  });

  it('createWorldBankChinaGDPFeed: should create valid World Bank China GDP feed', () => {
    const feed = createWorldBankChinaGDPFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('China');
    expect(feed.unit).toBe('percent');
  });

  it('createWorldBankInflationFeed: should create valid World Bank inflation feed', () => {
    const feed = createWorldBankInflationFeed();
    validateFeedMetadata(feed, 'macro');
    expect(feed.name).toContain('Inflation');
  });
});

// =============================================================================
// Bootstrap Feed Registry
// =============================================================================

describe('Bootstrap Feed Registry', () => {
  it('should return all bootstrap feeds', () => {
    const feeds = getBootstrapFeeds();
    expect(Array.isArray(feeds)).toBe(true);
    expect(feeds.length).toBeGreaterThan(30);

    for (const feed of feeds) {
      expect(feed.id).toBeDefined();
      expect(feed.name).toBeDefined();
      expect(feed.category).toBeDefined();
    }
  });

  it('should include crypto feeds', () => {
    const feeds = getBootstrapFeeds();
    const cryptoFeeds = feeds.filter(f => f.category === 'crypto');
    expect(cryptoFeeds.length).toBeGreaterThan(0);
  });

  it('should include macro feeds', () => {
    const feeds = getBootstrapFeeds();
    const macroFeeds = feeds.filter(f => f.category === 'macro');
    expect(macroFeeds.length).toBeGreaterThan(0);
  });

  it('should include weather feeds', () => {
    const feeds = getBootstrapFeeds();
    const weatherFeeds = feeds.filter(f => f.category === 'weather');
    expect(weatherFeeds.length).toBeGreaterThan(0);
  });

  it('all feeds should have origin-only CID', () => {
    const feeds = getBootstrapFeeds();
    for (const feed of feeds) {
      expect(isOriginOnly(feed.cid)).toBe(true);
    }
  });

  it('all feeds should have redistribution allowed', () => {
    const feeds = getBootstrapFeeds();
    for (const feed of feeds) {
      expect(feed.license.redistributionAllowed).toBe(true);
    }
  });
});

// =============================================================================
// getBootstrapFeedByName
// =============================================================================

describe('getBootstrapFeedByName', () => {
  it('should find Bitcoin feed', () => {
    const feed = getBootstrapFeedByName('bitcoin');
    expect(feed).toBeDefined();
    expect(feed!.name.toLowerCase()).toContain('bitcoin');
  });

  it('should be case insensitive', () => {
    const feed1 = getBootstrapFeedByName('BITCOIN');
    const feed2 = getBootstrapFeedByName('Bitcoin');
    const feed3 = getBootstrapFeedByName('bitcoin');

    expect(feed1).toBeDefined();
    expect(feed2).toBeDefined();
    expect(feed3).toBeDefined();
  });

  it('should return undefined for unknown feed', () => {
    const feed = getBootstrapFeedByName('nonexistent-feed-xyz-123');
    expect(feed).toBe(undefined);
  });

  it('should find partial matches', () => {
    const feed = getBootstrapFeedByName('Federal Funds');
    expect(feed).toBeDefined();
  });
});

// =============================================================================
// getBootstrapFeedsByCategory
// =============================================================================

describe('getBootstrapFeedsByCategory', () => {
  it('should return crypto feeds', () => {
    const feeds = getBootstrapFeedsByCategory('crypto');
    expect(Array.isArray(feeds)).toBe(true);
    expect(feeds.length).toBeGreaterThan(0);

    for (const feed of feeds) {
      expect(feed.category).toBe('crypto');
    }
  });

  it('should return macro feeds', () => {
    const feeds = getBootstrapFeedsByCategory('macro');
    expect(feeds.length).toBeGreaterThan(0);

    for (const feed of feeds) {
      expect(feed.category).toBe('macro');
    }
  });

  it('should return weather feeds', () => {
    const feeds = getBootstrapFeedsByCategory('weather');
    expect(feeds.length).toBeGreaterThan(0);
  });

  it('should return health feeds', () => {
    const feeds = getBootstrapFeedsByCategory('health');
    expect(feeds.length).toBeGreaterThan(0);
  });

  it('should return empty array for unknown category', () => {
    const feeds = getBootstrapFeedsByCategory('nonexistent' as FeedMetadata['category']);
    expect(Array.isArray(feeds)).toBe(true);
    expect(feeds.length).toBe(0);
  });
});

// =============================================================================
// Feed Metadata Quality
// =============================================================================

describe('Feed Metadata Quality', () => {
  it('All feeds should have valid coverage dates', () => {
    const feeds = getBootstrapFeeds();
    const now = Date.now();

    for (const feed of feeds) {
      // Some feeds have historical data predating the Unix epoch (negative timestamps)
      expect(typeof feed.coverage.start).toBe('number');
      expect(Number.isFinite(feed.coverage.start)).toBe(true);
      expect(feed.coverage.end).toBeGreaterThan(feed.coverage.start);
      expect(feed.coverage.end <= now + 86400000).toBe(true);
    }
  });

  it('All feeds should have valid source URLs', () => {
    const feeds = getBootstrapFeeds();

    for (const feed of feeds) {
      expect(feed.source.url).toBeDefined();
      expect(
        feed.source.url!.startsWith('http://') || feed.source.url!.startsWith('https://')
      ).toBe(true);
    }
  });

  it('All feeds should have unique IDs', () => {
    const feeds = getBootstrapFeeds();
    const ids = feeds.map(f => f.id);
    const uniqueIds = new Set(ids);

    expect(uniqueIds.size).toBe(ids.length);
  });
});
