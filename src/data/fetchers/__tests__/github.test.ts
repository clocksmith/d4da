/**
 * GitHub Fetcher Unit Tests
 *
 * Tests for the GitHubFetcher class and related utilities:
 * - API response parsing
 * - Error handling (rate limits, network errors, 202 retry)
 * - Demo data generation
 * - Time series point structure
 * - Weekly commit data fetching
 *
 * Note: These tests mock the global fetch to avoid actual API calls.
 */

import {
  GitHubFetcher,
  GITHUB_REPOS,
  createDemoGitHubData,
  type CommitActivityPoint,
  type TimeSeriesPoint,
  type FetchResult,
} from '../github';
import { ApiErrorCode } from '../../../lib/result';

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

function assertGreaterThan(actual: number, expected: number, message: string): void {
  if (actual <= expected) {
    throw new Error(`${message}: expected ${actual} > ${expected}`);
  }
}

function assertGreaterOrEqual(actual: number, expected: number, message: string): void {
  if (actual < expected) {
    throw new Error(`${message}: expected ${actual} >= ${expected}`);
  }
}

function assertLessOrEqual(actual: number, expected: number, message: string): void {
  if (actual > expected) {
    throw new Error(`${message}: expected ${actual} <= ${expected}`);
  }
}

// =============================================================================
// Mock Fetch
// =============================================================================

type FetchFn = typeof globalThis.fetch;
let originalFetch: FetchFn | undefined;

function installMockFetch(handler: FetchFn): void {
  originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: FetchFn }).fetch = handler;
}

function restoreFetch(): void {
  if (originalFetch) {
    (globalThis as unknown as { fetch: FetchFn }).fetch = originalFetch;
    originalFetch = undefined;
  }
}

/**
 * Create mock GitHub commit activity response.
 * GitHub returns array of { days: number[], total: number, week: number }
 */
function createMockCommitActivityResponse(count: number = 10): object[] {
  const activities: object[] = [];
  const now = Math.floor(Date.now() / 1000);

  for (let i = count - 1; i >= 0; i--) {
    const weekStart = now - i * 7 * 24 * 60 * 60;
    const total = Math.floor(20 + Math.random() * 50);
    const days: number[] = [];
    let remaining = total;

    for (let day = 0; day < 7; day++) {
      const dayCommits = day < 6 ? Math.floor(remaining / (7 - day)) : remaining;
      days.push(dayCommits);
      remaining -= dayCommits;
    }

    activities.push({
      days,
      total,
      week: weekStart,
    });
  }

  return activities;
}

/**
 * Create mock GitHub repo info response.
 */
function createMockRepoResponse(owner: string, repo: string): object {
  return {
    id: Math.floor(Math.random() * 1000000),
    name: repo,
    full_name: `${owner}/${repo}`,
    stargazers_count: Math.floor(Math.random() * 100000),
    forks_count: Math.floor(Math.random() * 50000),
    open_issues_count: Math.floor(Math.random() * 1000),
    created_at: '2010-01-01T00:00:00Z',
    updated_at: new Date().toISOString(),
    pushed_at: new Date().toISOString(),
  };
}

// =============================================================================
// Tests: Type Interfaces
// =============================================================================

await test('CommitActivityPoint: should have required fields', () => {
  const point: CommitActivityPoint = {
    eventTime: Date.now() as number & { readonly __brand: 'Timestamp' },
    ingestTime: Date.now() as number & { readonly __brand: 'Timestamp' },
    value: 42,
  };

  assertExists(point.eventTime, 'Should have eventTime');
  assertExists(point.ingestTime, 'Should have ingestTime');
  assertEqual(point.value, 42, 'Value should be 42');
});

await test('CommitActivityPoint: should support optional dailyBreakdown', () => {
  const point: CommitActivityPoint = {
    eventTime: Date.now() as number & { readonly __brand: 'Timestamp' },
    ingestTime: Date.now() as number & { readonly __brand: 'Timestamp' },
    value: 42,
    dailyBreakdown: [5, 8, 10, 7, 6, 4, 2],
  };

  assertExists(point.dailyBreakdown, 'Should have dailyBreakdown');
  assertEqual(point.dailyBreakdown.length, 7, 'Daily breakdown should have 7 days');
});

await test('TimeSeriesPoint: should be alias for CommitActivityPoint', () => {
  const point: TimeSeriesPoint = {
    eventTime: Date.now() as number & { readonly __brand: 'Timestamp' },
    ingestTime: Date.now() as number & { readonly __brand: 'Timestamp' },
    value: 100,
  };

  assertExists(point.eventTime, 'TimeSeriesPoint should have eventTime');
  assertExists(point.value, 'TimeSeriesPoint should have value');
});

await test('FetchResult: should have required fields', () => {
  const result: FetchResult = {
    repo: 'bitcoin/bitcoin',
    points: [],
    dataHash: 'abc123' as string & { readonly __brand: 'Hash' },
    fetchedAt: Date.now() as number & { readonly __brand: 'Timestamp' },
    sourceUrl: 'https://api.github.com/repos/bitcoin/bitcoin/stats/commit_activity',
  };

  assertEqual(result.repo, 'bitcoin/bitcoin', 'Repo should match');
  assertExists(result.points, 'Should have points');
  assertExists(result.dataHash, 'Should have dataHash');
  assertExists(result.fetchedAt, 'Should have fetchedAt');
  assertExists(result.sourceUrl, 'Should have sourceUrl');
});

// =============================================================================
// Tests: GITHUB_REPOS Constants
// =============================================================================

await test('GITHUB_REPOS: should have BITCOIN', () => {
  assertEqual(GITHUB_REPOS.BITCOIN, 'bitcoin/bitcoin', 'BITCOIN should be bitcoin/bitcoin');
});

await test('GITHUB_REPOS: should have ETHEREUM', () => {
  assertEqual(GITHUB_REPOS.ETHEREUM, 'ethereum/go-ethereum', 'ETHEREUM should be ethereum/go-ethereum');
});

await test('GITHUB_REPOS: should have REACT', () => {
  assertEqual(GITHUB_REPOS.REACT, 'facebook/react', 'REACT should be facebook/react');
});

await test('GITHUB_REPOS: should have LINUX', () => {
  assertEqual(GITHUB_REPOS.LINUX, 'torvalds/linux', 'LINUX should be torvalds/linux');
});

await test('GITHUB_REPOS: should have DUCKDB', () => {
  assertEqual(GITHUB_REPOS.DUCKDB, 'duckdb/duckdb', 'DUCKDB should be duckdb/duckdb');
});

await test('GITHUB_REPOS: should have multiple repos', () => {
  const repoCount = Object.keys(GITHUB_REPOS).length;
  assertGreaterOrEqual(repoCount, 10, 'Should have at least 10 repos');
});

// =============================================================================
// Tests: GitHubFetcher Constructor
// =============================================================================

await test('GitHubFetcher: should create without token', () => {
  const fetcher = new GitHubFetcher();
  assertExists(fetcher, 'Fetcher should be created');
});

await test('GitHubFetcher: should accept token', () => {
  const fetcher = new GitHubFetcher('ghp_xxxxxxxxxxxx');
  assertExists(fetcher, 'Fetcher should be created with token');
});

// =============================================================================
// Tests: GitHubFetcher.getCommitActivity
// =============================================================================

await test('GitHubFetcher.getCommitActivity: should parse successful response', async () => {
  const mockActivity = createMockCommitActivityResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockActivity), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 5, 'Should have 5 weeks');

    // Verify activity structure
    const activity = result.value[0];
    assertExists(activity.days, 'Activity should have days');
    assertExists(activity.total, 'Activity should have total');
    assertExists(activity.week, 'Activity should have week');
    assertEqual(activity.days.length, 7, 'Days should have 7 entries');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getCommitActivity: should handle 202 with retry', async () => {
  let callCount = 0;
  const mockActivity = createMockCommitActivityResponse(3);

  installMockFetch(async () => {
    callCount++;
    if (callCount === 1) {
      return new Response(JSON.stringify({}), { status: 202 });
    }
    return new Response(JSON.stringify(mockActivity), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(result.ok, 'Should succeed after retry');
    if (!result.ok) return;
    assertEqual(result.value.length, 3, 'Should have 3 weeks');
    assertGreaterOrEqual(callCount, 2, 'Should have made at least 2 requests');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getCommitActivity: should handle rate limit error', async () => {
  installMockFetch(async () => {
    return new Response('Rate limited', { status: 429 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
    assertEqual(result.error.retryable, true, 'Should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getCommitActivity: should handle 403 as rate limit', async () => {
  installMockFetch(async () => {
    return new Response('Forbidden', { status: 403 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.RATE_LIMITED, 'Should be rate limit error');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getCommitActivity: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('nonexistent', 'repo');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getCommitActivity: should handle server error', async () => {
  installMockFetch(async () => {
    return new Response('Internal error', { status: 500 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.retryable, true, 'Server errors should be retryable');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getCommitActivity: should handle network error', async () => {
  installMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NETWORK_ERROR, 'Should be network error');
    assertEqual(result.error.retryable, true, 'Network errors should be retryable');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: GitHubFetcher.getRepoInfo
// =============================================================================

await test('GitHubFetcher.getRepoInfo: should parse successful response', async () => {
  const mockRepo = createMockRepoResponse('bitcoin', 'bitcoin');

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockRepo), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getRepoInfo('bitcoin', 'bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.full_name, 'bitcoin/bitcoin', 'Full name should match');
    assertExists(result.value.stargazers_count, 'Should have stargazers_count');
    assertExists(result.value.forks_count, 'Should have forks_count');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getRepoInfo: should handle 404 error', async () => {
  installMockFetch(async () => {
    return new Response('Not found', { status: 404 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getRepoInfo('nonexistent', 'repo');

    assert(!result.ok, 'Should fail');
    if (result.ok) return;
    assertEqual(result.error.code, ApiErrorCode.NOT_FOUND, 'Should be not found error');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: GitHubFetcher.getWeeklyCommits
// =============================================================================

await test('GitHubFetcher.getWeeklyCommits: should return time series points', async () => {
  const mockActivity = createMockCommitActivityResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockActivity), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getWeeklyCommits('bitcoin', 'bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check point structure
    const point = result.value[0];
    assertExists(point.eventTime, 'Point should have eventTime');
    assertExists(point.ingestTime, 'Point should have ingestTime');
    assertExists(point.value, 'Point should have value');
    assertExists(point.dailyBreakdown, 'Point should have dailyBreakdown');
    assertEqual(point.dailyBreakdown!.length, 7, 'Daily breakdown should have 7 days');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getWeeklyCommits: should sort by time ascending', async () => {
  const mockActivity = createMockCommitActivityResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockActivity), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getWeeklyCommits('bitcoin', 'bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Verify ascending order
    for (let i = 1; i < result.value.length; i++) {
      assertGreaterOrEqual(
        result.value[i].eventTime,
        result.value[i - 1].eventTime,
        'Points should be sorted ascending'
      );
    }
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.getWeeklyCommits: should propagate errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getWeeklyCommits('bitcoin', 'bitcoin');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: GitHubFetcher.fetchSeries
// =============================================================================

await test('GitHubFetcher.fetchSeries: should return complete fetch result', async () => {
  const mockActivity = createMockCommitActivityResponse(10);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockActivity), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.fetchSeries('bitcoin/bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;

    // Check FetchResult structure
    assertEqual(result.value.repo, 'bitcoin/bitcoin', 'Repo should match');
    assertExists(result.value.points, 'Should have points');
    assertExists(result.value.dataHash, 'Should have data hash');
    assertExists(result.value.fetchedAt, 'Should have fetchedAt');
    assertExists(result.value.sourceUrl, 'Should have source URL');
    assert(result.value.sourceUrl.includes('bitcoin/bitcoin'), 'Source URL should contain repo path');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.fetchSeries: should compute data hash', async () => {
  const mockActivity = createMockCommitActivityResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockActivity), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.fetchSeries('bitcoin/bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assert(result.value.dataHash.length > 0, 'Data hash should not be empty');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.fetchSeries: same data should produce same hash', async () => {
  const mockActivity = createMockCommitActivityResponse(5);

  installMockFetch(async () => {
    return new Response(JSON.stringify(mockActivity), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result1 = await fetcher.fetchSeries('bitcoin/bitcoin');
    const result2 = await fetcher.fetchSeries('bitcoin/bitcoin');

    assert(result1.ok && result2.ok, 'Both should succeed');
    if (!result1.ok || !result2.ok) return;
    assertEqual(result1.value.dataHash, result2.value.dataHash, 'Hashes should match');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.fetchSeries: should handle invalid repo path', async () => {
  const fetcher = new GitHubFetcher();
  const result = await fetcher.fetchSeries('invalidpath');

  assert(!result.ok, 'Should fail');
  if (result.ok) return;
  assertEqual(result.error.code, ApiErrorCode.INVALID_RESPONSE, 'Should be invalid response error');
  assert(result.error.message.includes('Invalid repo path'), 'Error message should mention invalid path');
});

await test('GitHubFetcher.fetchSeries: should propagate fetch errors', async () => {
  installMockFetch(async () => {
    return new Response('Error', { status: 500 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.fetchSeries('bitcoin/bitcoin');

    assert(!result.ok, 'Should fail');
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Tests: createDemoGitHubData
// =============================================================================

await test('createDemoGitHubData: should generate bitcoin data', () => {
  const data = createDemoGitHubData('bitcoin/bitcoin', 30);

  assertEqual(data.length, 31, 'Should generate weeks + 1 points');

  // Verify structure
  const point = data[0];
  assertExists(point.eventTime, 'Point should have eventTime');
  assertExists(point.ingestTime, 'Point should have ingestTime');
  assertExists(point.value, 'Point should have value');
  assertExists(point.dailyBreakdown, 'Point should have dailyBreakdown');
  assertEqual(point.dailyBreakdown!.length, 7, 'Daily breakdown should have 7 days');
});

await test('createDemoGitHubData: should generate different base commits for different repos', () => {
  const bitcoinData = createDemoGitHubData('bitcoin/bitcoin', 10);
  const linuxData = createDemoGitHubData('torvalds/linux', 10);

  // Linux should have higher commit count than Bitcoin (baseCommits: 200 vs 30)
  const bitcoinAvg = bitcoinData.reduce((sum, p) => sum + p.value, 0) / bitcoinData.length;
  const linuxAvg = linuxData.reduce((sum, p) => sum + p.value, 0) / linuxData.length;

  assertGreaterThan(linuxAvg, bitcoinAvg, 'Linux average should be higher than Bitcoin');
});

await test('createDemoGitHubData: should generate ethereum data', () => {
  const data = createDemoGitHubData('ethereum/go-ethereum', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoGitHubData: should generate react data', () => {
  const data = createDemoGitHubData('facebook/react', 10);

  assertGreaterThan(data.length, 0, 'Should generate data');
  assertGreaterThan(data[0].value, 0, 'Value should be positive');
});

await test('createDemoGitHubData: should generate data for unknown repos', () => {
  const data = createDemoGitHubData('unknown/repo', 10);

  assertGreaterThan(data.length, 0, 'Should generate data even for unknown repos');
});

await test('createDemoGitHubData: should have ascending timestamps', () => {
  const data = createDemoGitHubData('bitcoin/bitcoin', 30);

  for (let i = 1; i < data.length; i++) {
    assertGreaterThan(
      data[i].eventTime,
      data[i - 1].eventTime,
      'Timestamps should be ascending'
    );
  }
});

await test('createDemoGitHubData: daily breakdown should have reasonable distribution', () => {
  const data = createDemoGitHubData('bitcoin/bitcoin', 10);

  for (const point of data) {
    assertExists(point.dailyBreakdown, 'Should have daily breakdown');
    assertEqual(point.dailyBreakdown!.length, 7, 'Should have 7 days');

    // Verify all days are non-negative
    for (const dayCount of point.dailyBreakdown!) {
      assertGreaterOrEqual(dayCount, 0, 'Day count should be non-negative');
    }
  }
});

await test('createDemoGitHubData: should have positive values', () => {
  const data = createDemoGitHubData('bitcoin/bitcoin', 30);

  for (const point of data) {
    assertGreaterOrEqual(point.value, 1, 'Value should be at least 1');
  }
});

await test('createDemoGitHubData: should handle zero weeks', () => {
  const data = createDemoGitHubData('bitcoin/bitcoin', 0);

  assertEqual(data.length, 1, 'Should have one point for zero weeks');
});

await test('createDemoGitHubData: should handle large week counts', () => {
  const data = createDemoGitHubData('bitcoin/bitcoin', 100);

  assertEqual(data.length, 101, 'Should handle large week counts');

  // Values should still be reasonable
  const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
  assertGreaterThan(avg, 0, 'Average should be positive');
  assertLessOrEqual(avg, 500, 'Average should be reasonable');
});

await test('createDemoGitHubData: case insensitive repo matching', () => {
  const data1 = createDemoGitHubData('BITCOIN/BITCOIN', 5);
  const data2 = createDemoGitHubData('bitcoin/bitcoin', 5);

  // Both should use the same base commits (case insensitive)
  // They won't be identical due to randomness, but should use same base
  const avg1 = data1.reduce((sum, p) => sum + p.value, 0) / data1.length;
  const avg2 = data2.reduce((sum, p) => sum + p.value, 0) / data2.length;

  // Both should be around 30 (bitcoin's base)
  assertGreaterThan(avg1, 10, 'Average should be reasonable for bitcoin');
  assertLessOrEqual(avg1, 100, 'Average should be reasonable for bitcoin');
  assertGreaterThan(avg2, 10, 'Average should be reasonable for bitcoin');
  assertLessOrEqual(avg2, 100, 'Average should be reasonable for bitcoin');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('GitHubFetcher.getCommitActivity: should handle empty response', async () => {
  installMockFetch(async () => {
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assert(result.ok, 'Should succeed');
    if (!result.ok) return;
    assertEqual(result.value.length, 0, 'Should return empty array');
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher: should include proper headers', async () => {
  let capturedHeaders: Headers | undefined;

  installMockFetch(async (url, init) => {
    capturedHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assertExists(capturedHeaders, 'Headers should be captured');
    assertEqual(
      capturedHeaders!.get('Accept'),
      'application/vnd.github.v3+json',
      'Should set GitHub API accept header'
    );
    assertEqual(
      capturedHeaders!.get('User-Agent'),
      'D4DA/1.0',
      'Should set User-Agent header'
    );
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher: should include auth header when token provided', async () => {
  let capturedHeaders: Headers | undefined;

  installMockFetch(async (url, init) => {
    capturedHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher('ghp_testtoken123');
    await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assertExists(capturedHeaders, 'Headers should be captured');
    assertEqual(
      capturedHeaders!.get('Authorization'),
      'Bearer ghp_testtoken123',
      'Should set Authorization header'
    );
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher: should not include auth header without token', async () => {
  let capturedHeaders: Headers | undefined;

  installMockFetch(async (url, init) => {
    capturedHeaders = new Headers(init?.headers);
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    await fetcher.getCommitActivity('bitcoin', 'bitcoin');

    assertExists(capturedHeaders, 'Headers should be captured');
    assertEqual(
      capturedHeaders!.get('Authorization'),
      null,
      'Should not have Authorization header'
    );
  } finally {
    restoreFetch();
  }
});

await test('GitHubFetcher.fetchSeries: URL should be correct', async () => {
  let capturedUrl: string | undefined;

  installMockFetch(async (url) => {
    capturedUrl = url.toString();
    return new Response(JSON.stringify([]), { status: 200 });
  });

  try {
    const fetcher = new GitHubFetcher();
    await fetcher.fetchSeries('bitcoin/bitcoin');

    assertExists(capturedUrl, 'URL should be captured');
    assert(
      capturedUrl!.includes('https://api.github.com/repos/bitcoin/bitcoin/stats/commit_activity'),
      'URL should be correct GitHub API endpoint'
    );
  } finally {
    restoreFetch();
  }
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('GitHub Fetcher Tests Summary');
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
