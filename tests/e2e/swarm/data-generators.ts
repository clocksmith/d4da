/**
 * Test Data Generators for Swarm Testing
 *
 * Creates synthetic feeds with:
 * - Various sizes (tiny to large)
 * - Different resolutions (tick to yearly)
 * - Multiple data patterns (random, trending, cyclical)
 * - Cross-category alignment scenarios
 */

import { Resolution, type ResolutionLevel } from '../../../src/catalog/types';

// =============================================================================
// Types
// =============================================================================

export interface TestFeed {
  id: string;
  name: string;
  category: 'price' | 'weather' | 'economic' | 'custom';
  resolution: ResolutionLevel;
  pointCount: number;
  startTime: number;
  endTime: number;
  timestamps: Float64Array;
  values: Float64Array;
  /** Approximate size in bytes */
  sizeBytes: number;
}

export type DataPattern = 'random' | 'trending' | 'cyclical' | 'step' | 'sparse';

export interface FeedGeneratorOptions {
  /** Feed identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Data category */
  category: 'price' | 'weather' | 'economic' | 'custom';
  /** Time resolution */
  resolution: ResolutionLevel;
  /** Number of data points */
  pointCount: number;
  /** Start timestamp (Unix ms) */
  startTime: number;
  /** Data pattern */
  pattern: DataPattern;
  /** Base value for pattern */
  baseValue: number;
  /** Volatility (0-1) */
  volatility: number;
  /** Sparsity for sparse pattern (0-1, fraction of missing points) */
  sparsity?: number;
}

// =============================================================================
// Resolution Intervals
// =============================================================================

const RESOLUTION_INTERVALS: { [key: number]: number } = {
  [Resolution.RAW]: 1000, // 1 second
  [Resolution.HOURLY]: 60 * 60 * 1000,
  [Resolution.DAILY]: 24 * 60 * 60 * 1000,
  [Resolution.WEEKLY]: 7 * 24 * 60 * 60 * 1000,
  [Resolution.MONTHLY]: 30 * 24 * 60 * 60 * 1000,
  [Resolution.YEARLY]: 365 * 24 * 60 * 60 * 1000,
};

// =============================================================================
// Pattern Generators
// =============================================================================

function generateRandomWalk(
  count: number,
  baseValue: number,
  volatility: number
): number[] {
  const values: number[] = [baseValue];
  for (let i = 1; i < count; i++) {
    const change = (Math.random() - 0.5) * 2 * volatility * values[i - 1];
    values.push(Math.max(0, values[i - 1] + change));
  }
  return values;
}

function generateTrending(
  count: number,
  baseValue: number,
  volatility: number
): number[] {
  const trend = (Math.random() - 0.3) * 0.001; // Slight upward bias
  const values: number[] = [baseValue];
  for (let i = 1; i < count; i++) {
    const noise = (Math.random() - 0.5) * 2 * volatility * values[i - 1];
    const trendComponent = values[i - 1] * trend;
    values.push(Math.max(0, values[i - 1] + trendComponent + noise));
  }
  return values;
}

function generateCyclical(
  count: number,
  baseValue: number,
  volatility: number
): number[] {
  const period = Math.floor(count / 4); // 4 cycles
  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    const cycle = Math.sin((2 * Math.PI * i) / period) * baseValue * 0.3;
    const noise = (Math.random() - 0.5) * 2 * volatility * baseValue;
    values.push(Math.max(0, baseValue + cycle + noise));
  }
  return values;
}

function generateStep(
  count: number,
  baseValue: number,
  volatility: number
): number[] {
  const values: number[] = [];
  let currentLevel = baseValue;
  const stepInterval = Math.floor(count / 5); // 5 steps

  for (let i = 0; i < count; i++) {
    if (i > 0 && i % stepInterval === 0) {
      currentLevel *= 1 + (Math.random() - 0.5) * 0.4; // +/-20% step
    }
    const noise = (Math.random() - 0.5) * 2 * volatility * currentLevel;
    values.push(Math.max(0, currentLevel + noise));
  }
  return values;
}

function generateSparse(
  count: number,
  baseValue: number,
  volatility: number,
  sparsity: number
): { timestamps: number[]; values: number[] } {
  const allValues = generateRandomWalk(count, baseValue, volatility);
  const timestamps: number[] = [];
  const values: number[] = [];

  for (let i = 0; i < count; i++) {
    if (Math.random() > sparsity) {
      timestamps.push(i);
      values.push(allValues[i]);
    }
  }

  return { timestamps, values };
}

// =============================================================================
// Feed Generator
// =============================================================================

/**
 * Generate a test feed with specified characteristics
 */
export function generateFeed(options: FeedGeneratorOptions): TestFeed {
  const {
    id,
    name,
    category,
    resolution,
    pointCount,
    startTime,
    pattern,
    baseValue,
    volatility,
    sparsity = 0.3,
  } = options;

  const interval = RESOLUTION_INTERVALS[resolution];
  let timestamps: Float64Array;
  let values: Float64Array;

  if (pattern === 'sparse') {
    const sparse = generateSparse(pointCount, baseValue, volatility, sparsity);
    timestamps = new Float64Array(sparse.timestamps.map((i) => startTime + i * interval));
    values = new Float64Array(sparse.values);
  } else {
    // Regular timestamps
    timestamps = new Float64Array(pointCount);
    for (let i = 0; i < pointCount; i++) {
      timestamps[i] = startTime + i * interval;
    }

    // Generate values based on pattern
    let rawValues: number[];
    switch (pattern) {
      case 'random':
        rawValues = generateRandomWalk(pointCount, baseValue, volatility);
        break;
      case 'trending':
        rawValues = generateTrending(pointCount, baseValue, volatility);
        break;
      case 'cyclical':
        rawValues = generateCyclical(pointCount, baseValue, volatility);
        break;
      case 'step':
        rawValues = generateStep(pointCount, baseValue, volatility);
        break;
      default:
        rawValues = generateRandomWalk(pointCount, baseValue, volatility);
    }
    values = new Float64Array(rawValues);
  }

  const endTime = timestamps[timestamps.length - 1];
  const sizeBytes = timestamps.byteLength + values.byteLength;

  return {
    id,
    name,
    category,
    resolution,
    pointCount: timestamps.length,
    startTime,
    endTime,
    timestamps,
    values,
    sizeBytes,
  };
}

// =============================================================================
// Preset Feed Collections
// =============================================================================

const ONE_DAY = 24 * 60 * 60 * 1000;
const ONE_YEAR = 365 * ONE_DAY;
const BASE_TIME = Date.now() - ONE_YEAR;

/**
 * Small feeds for basic connectivity testing
 */
export function generateTinyFeeds(): TestFeed[] {
  return [
    generateFeed({
      id: 'tiny-price-1',
      name: 'BTC Daily (1 month)',
      category: 'price',
      resolution: Resolution.DAILY,
      pointCount: 30,
      startTime: BASE_TIME,
      pattern: 'trending',
      baseValue: 40000,
      volatility: 0.03,
    }),
    generateFeed({
      id: 'tiny-weather-1',
      name: 'NYC Temperature (1 week)',
      category: 'weather',
      resolution: Resolution.HOURLY,
      pointCount: 168,
      startTime: BASE_TIME,
      pattern: 'cyclical',
      baseValue: 20,
      volatility: 0.1,
    }),
  ];
}

/**
 * Medium feeds for typical usage testing
 */
export function generateMediumFeeds(): TestFeed[] {
  return [
    generateFeed({
      id: 'med-btc-daily',
      name: 'BTC Daily (5 years)',
      category: 'price',
      resolution: Resolution.DAILY,
      pointCount: 1825,
      startTime: BASE_TIME - 5 * ONE_YEAR,
      pattern: 'trending',
      baseValue: 10000,
      volatility: 0.04,
    }),
    generateFeed({
      id: 'med-eth-hourly',
      name: 'ETH Hourly (6 months)',
      category: 'price',
      resolution: Resolution.HOURLY,
      pointCount: 4380,
      startTime: BASE_TIME - 180 * ONE_DAY,
      pattern: 'random',
      baseValue: 2000,
      volatility: 0.02,
    }),
    generateFeed({
      id: 'med-sp500-daily',
      name: 'S&P 500 Daily (10 years)',
      category: 'price',
      resolution: Resolution.DAILY,
      pointCount: 2520, // ~252 trading days/year
      startTime: BASE_TIME - 10 * ONE_YEAR,
      pattern: 'trending',
      baseValue: 2000,
      volatility: 0.015,
    }),
    generateFeed({
      id: 'med-weather-global',
      name: 'Global Avg Temp (50 years)',
      category: 'weather',
      resolution: Resolution.MONTHLY,
      pointCount: 600,
      startTime: BASE_TIME - 50 * ONE_YEAR,
      pattern: 'cyclical',
      baseValue: 15,
      volatility: 0.05,
    }),
    generateFeed({
      id: 'med-gdp-quarterly',
      name: 'US GDP (30 years)',
      category: 'economic',
      resolution: Resolution.MONTHLY, // Quarterly approximated
      pointCount: 120,
      startTime: BASE_TIME - 30 * ONE_YEAR,
      pattern: 'trending',
      baseValue: 10000,
      volatility: 0.01,
    }),
  ];
}

/**
 * Large feeds for stress testing
 */
export function generateLargeFeeds(): TestFeed[] {
  return [
    generateFeed({
      id: 'large-btc-tick',
      name: 'BTC Tick Data (1 day)',
      category: 'price',
      resolution: Resolution.RAW,
      pointCount: 86400, // 1 per second
      startTime: BASE_TIME,
      pattern: 'random',
      baseValue: 45000,
      volatility: 0.001,
    }),
    generateFeed({
      id: 'large-weather-network',
      name: 'Weather Stations (1 year, sparse)',
      category: 'weather',
      resolution: Resolution.HOURLY,
      pointCount: 100000,
      startTime: BASE_TIME - ONE_YEAR,
      pattern: 'sparse',
      baseValue: 18,
      volatility: 0.15,
      sparsity: 0.4,
    }),
    generateFeed({
      id: 'large-multi-asset',
      name: 'Multi-Asset Hourly (2 years)',
      category: 'price',
      resolution: Resolution.HOURLY,
      pointCount: 17520,
      startTime: BASE_TIME - 2 * ONE_YEAR,
      pattern: 'step',
      baseValue: 100,
      volatility: 0.02,
    }),
  ];
}

// =============================================================================
// Cross-Feed Alignment Scenarios
// =============================================================================

export interface AlignmentScenario {
  name: string;
  description: string;
  feeds: TestFeed[];
  /** Expected correlation between feeds */
  expectedCorrelation: 'high' | 'low' | 'inverse';
}

/**
 * Generate feeds for ASOF JOIN alignment testing
 */
export function generateAlignmentScenarios(): AlignmentScenario[] {
  const baseTime = BASE_TIME;

  // Scenario 1: Correlated assets (BTC & ETH)
  const btcHourly = generateFeed({
    id: 'align-btc',
    name: 'BTC Hourly',
    category: 'price',
    resolution: Resolution.HOURLY,
    pointCount: 720, // 30 days
    startTime: baseTime,
    pattern: 'trending',
    baseValue: 40000,
    volatility: 0.02,
  });

  // ETH follows BTC with lag and noise
  const ethTimestamps = new Float64Array(btcHourly.timestamps.length);
  const ethValues = new Float64Array(btcHourly.values.length);
  for (let i = 0; i < btcHourly.timestamps.length; i++) {
    ethTimestamps[i] = btcHourly.timestamps[i] + 5 * 60 * 1000; // 5 min offset
    const btcReturn = i > 0 ? btcHourly.values[i] / btcHourly.values[i - 1] : 1;
    ethValues[i] =
      i > 0
        ? ethValues[i - 1] * (0.3 + 0.7 * btcReturn) * (1 + (Math.random() - 0.5) * 0.01)
        : 2500;
  }
  const ethHourly: TestFeed = {
    id: 'align-eth',
    name: 'ETH Hourly',
    category: 'price',
    resolution: Resolution.HOURLY,
    pointCount: ethTimestamps.length,
    startTime: ethTimestamps[0],
    endTime: ethTimestamps[ethTimestamps.length - 1],
    timestamps: ethTimestamps,
    values: ethValues,
    sizeBytes: ethTimestamps.byteLength + ethValues.byteLength,
  };

  // Scenario 2: Different resolutions needing alignment
  const dailyGdp = generateFeed({
    id: 'align-gdp',
    name: 'GDP Quarterly',
    category: 'economic',
    resolution: Resolution.MONTHLY, // Quarterly
    pointCount: 40, // 10 years
    startTime: baseTime - 10 * ONE_YEAR,
    pattern: 'trending',
    baseValue: 20000,
    volatility: 0.005,
  });

  const dailyStocks = generateFeed({
    id: 'align-stocks',
    name: 'Stock Index Daily',
    category: 'price',
    resolution: Resolution.DAILY,
    pointCount: 2520, // 10 years
    startTime: baseTime - 10 * ONE_YEAR,
    pattern: 'trending',
    baseValue: 3000,
    volatility: 0.012,
  });

  // Scenario 3: Weather vs Energy (inverse in summer)
  const temperature = generateFeed({
    id: 'align-temp',
    name: 'Temperature Daily',
    category: 'weather',
    resolution: Resolution.DAILY,
    pointCount: 365,
    startTime: baseTime,
    pattern: 'cyclical',
    baseValue: 15,
    volatility: 0.1,
  });

  // Heating demand inversely correlated with temperature
  const heatingDemand: TestFeed = {
    id: 'align-heating',
    name: 'Heating Demand Daily',
    category: 'economic',
    resolution: Resolution.DAILY,
    pointCount: 365,
    startTime: baseTime,
    endTime: baseTime + 365 * ONE_DAY,
    timestamps: new Float64Array(temperature.timestamps),
    values: new Float64Array(
      Array.from(temperature.values).map((temp) => {
        const demand = Math.max(0, 20 - temp) * 10;
        return demand + (Math.random() - 0.5) * demand * 0.2;
      })
    ),
    sizeBytes: temperature.timestamps.byteLength + temperature.values.byteLength,
  };

  return [
    {
      name: 'Crypto Correlation',
      description: 'BTC and ETH with slight timestamp offset',
      feeds: [btcHourly, ethHourly],
      expectedCorrelation: 'high',
    },
    {
      name: 'Resolution Mismatch',
      description: 'Quarterly GDP vs Daily Stock prices',
      feeds: [dailyGdp, dailyStocks],
      expectedCorrelation: 'high',
    },
    {
      name: 'Weather vs Demand',
      description: 'Temperature inversely affects heating demand',
      feeds: [temperature, heatingDemand],
      expectedCorrelation: 'inverse',
    },
  ];
}

// =============================================================================
// Size Estimator
// =============================================================================

export interface SizeEstimate {
  feedCount: number;
  totalPoints: number;
  totalBytes: number;
  totalMB: number;
}

export function estimateFeedSetSize(feeds: TestFeed[]): SizeEstimate {
  const totalPoints = feeds.reduce((sum, f) => sum + f.pointCount, 0);
  const totalBytes = feeds.reduce((sum, f) => sum + f.sizeBytes, 0);

  return {
    feedCount: feeds.length,
    totalPoints,
    totalBytes,
    totalMB: Math.round(totalBytes / 1024 / 1024 * 100) / 100,
  };
}
