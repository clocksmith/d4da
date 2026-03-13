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

import { describe, it, expect } from 'vitest';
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

describe('Type Interfaces', () => {
  it('CommitActivityPoint: should have required fields', () => {
    const point: CommitActivityPoint = {
      eventTime: Date.now() as number & { readonly __brand: 'Timestamp' },
      ingestTime: Date.now() as number & { readonly __brand: 'Timestamp' },
      value: 42,
    };

    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBe(42);
  });

  it('CommitActivityPoint: should support optional dailyBreakdown', () => {
    const point: CommitActivityPoint = {
      eventTime: Date.now() as number & { readonly __brand: 'Timestamp' },
      ingestTime: Date.now() as number & { readonly __brand: 'Timestamp' },
      value: 42,
      dailyBreakdown: [5, 8, 10, 7, 6, 4, 2],
    };

    expect(point.dailyBreakdown).toBeDefined();
    expect(point.dailyBreakdown!.length).toBe(7);
  });

  it('TimeSeriesPoint: should be alias for CommitActivityPoint', () => {
    const point: TimeSeriesPoint = {
      eventTime: Date.now() as number & { readonly __brand: 'Timestamp' },
      ingestTime: Date.now() as number & { readonly __brand: 'Timestamp' },
      value: 100,
    };

    expect(point.eventTime).toBeDefined();
    expect(point.value).toBeDefined();
  });

  it('FetchResult: should have required fields', () => {
    const result: FetchResult = {
      repo: 'bitcoin/bitcoin',
      points: [],
      dataHash: 'abc123' as string & { readonly __brand: 'Hash' },
      fetchedAt: Date.now() as number & { readonly __brand: 'Timestamp' },
      sourceUrl: 'https://api.github.com/repos/bitcoin/bitcoin/stats/commit_activity',
    };

    expect(result.repo).toBe('bitcoin/bitcoin');
    expect(result.points).toBeDefined();
    expect(result.dataHash).toBeDefined();
    expect(result.fetchedAt).toBeDefined();
    expect(result.sourceUrl).toBeDefined();
  });
});

// =============================================================================
// Tests: GITHUB_REPOS Constants
// =============================================================================

describe('GITHUB_REPOS Constants', () => {
  it('should have BITCOIN', () => {
    expect(GITHUB_REPOS.BITCOIN).toBe('bitcoin/bitcoin');
  });

  it('should have ETHEREUM', () => {
    expect(GITHUB_REPOS.ETHEREUM).toBe('ethereum/go-ethereum');
  });

  it('should have REACT', () => {
    expect(GITHUB_REPOS.REACT).toBe('facebook/react');
  });

  it('should have LINUX', () => {
    expect(GITHUB_REPOS.LINUX).toBe('torvalds/linux');
  });

  it('should have DUCKDB', () => {
    expect(GITHUB_REPOS.DUCKDB).toBe('duckdb/duckdb');
  });

  it('should have multiple repos', () => {
    const repoCount = Object.keys(GITHUB_REPOS).length;
    expect(repoCount).toBeGreaterThanOrEqual(10);
  });
});

// =============================================================================
// Tests: GitHubFetcher Constructor
// =============================================================================

describe('GitHubFetcher Constructor', () => {
  it('should create without token', () => {
    const fetcher = new GitHubFetcher();
    expect(fetcher).toBeDefined();
  });

  it('should accept token', () => {
    const fetcher = new GitHubFetcher('ghp_xxxxxxxxxxxx');
    expect(fetcher).toBeDefined();
  });
});

// =============================================================================
// Tests: GitHubFetcher.getCommitActivity
// =============================================================================

describe('GitHubFetcher.getCommitActivity', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(5);

      // Verify activity structure
      const activity = result.value[0];
      expect(activity.days).toBeDefined();
      expect(activity.total).toBeDefined();
      expect(activity.week).toBeDefined();
      expect(activity.days.length).toBe(7);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 202 with retry', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(3);
      expect(callCount).toBeGreaterThanOrEqual(2);
    } finally {
      restoreFetch();
    }
  });

  it('should handle rate limit error', async () => {
    installMockFetch(async () => {
      return new Response('Rate limited', { status: 429 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 403 as rate limit', async () => {
    installMockFetch(async () => {
      return new Response('Forbidden', { status: 403 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.RATE_LIMITED);
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getCommitActivity('nonexistent', 'repo');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });

  it('should handle server error', async () => {
    installMockFetch(async () => {
      return new Response('Internal error', { status: 500 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle network error', async () => {
    installMockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NETWORK_ERROR);
      expect(result.error.retryable).toBe(true);
    } finally {
      restoreFetch();
    }
  });

  it('should handle empty response', async () => {
    installMockFetch(async () => {
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBe(0);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: GitHubFetcher.getRepoInfo
// =============================================================================

describe('GitHubFetcher.getRepoInfo', () => {
  it('should parse successful response', async () => {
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

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.full_name).toBe('bitcoin/bitcoin');
      expect(result.value.stargazers_count).toBeDefined();
      expect(result.value.forks_count).toBeDefined();
    } finally {
      restoreFetch();
    }
  });

  it('should handle 404 error', async () => {
    installMockFetch(async () => {
      return new Response('Not found', { status: 404 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getRepoInfo('nonexistent', 'repo');

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe(ApiErrorCode.NOT_FOUND);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: GitHubFetcher.getWeeklyCommits
// =============================================================================

describe('GitHubFetcher.getWeeklyCommits', () => {
  it('should return time series points', async () => {
    const mockActivity = createMockCommitActivityResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockActivity), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getWeeklyCommits('bitcoin', 'bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // Check point structure
      const point = result.value[0];
      expect(point.eventTime).toBeDefined();
      expect(point.ingestTime).toBeDefined();
      expect(point.value).toBeDefined();
      expect(point.dailyBreakdown).toBeDefined();
      expect(point.dailyBreakdown!.length).toBe(7);
    } finally {
      restoreFetch();
    }
  });

  it('should sort by time ascending', async () => {
    const mockActivity = createMockCommitActivityResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockActivity), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getWeeklyCommits('bitcoin', 'bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (let i = 1; i < result.value.length; i++) {
        expect(result.value[i].eventTime).toBeGreaterThanOrEqual(result.value[i - 1].eventTime);
      }
    } finally {
      restoreFetch();
    }
  });

  it('should propagate errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.getWeeklyCommits('bitcoin', 'bitcoin');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: GitHubFetcher.fetchSeries
// =============================================================================

describe('GitHubFetcher.fetchSeries', () => {
  it('should return complete fetch result', async () => {
    const mockActivity = createMockCommitActivityResponse(10);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockActivity), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.fetchSeries('bitcoin/bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.value.repo).toBe('bitcoin/bitcoin');
      expect(result.value.points).toBeDefined();
      expect(result.value.dataHash).toBeDefined();
      expect(result.value.fetchedAt).toBeDefined();
      expect(result.value.sourceUrl).toBeDefined();
      expect(result.value.sourceUrl).toContain('bitcoin/bitcoin');
    } finally {
      restoreFetch();
    }
  });

  it('should compute data hash', async () => {
    const mockActivity = createMockCommitActivityResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockActivity), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.fetchSeries('bitcoin/bitcoin');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.dataHash.length).toBeGreaterThan(0);
    } finally {
      restoreFetch();
    }
  });

  it('same data should produce same hash', async () => {
    const mockActivity = createMockCommitActivityResponse(5);

    installMockFetch(async () => {
      return new Response(JSON.stringify(mockActivity), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result1 = await fetcher.fetchSeries('bitcoin/bitcoin');
      const result2 = await fetcher.fetchSeries('bitcoin/bitcoin');

      expect(result1.ok && result2.ok).toBe(true);
      if (!result1.ok || !result2.ok) return;
      expect(result1.value.dataHash).toBe(result2.value.dataHash);
    } finally {
      restoreFetch();
    }
  });

  it('should handle invalid repo path', async () => {
    const fetcher = new GitHubFetcher();
    const result = await fetcher.fetchSeries('invalidpath');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(ApiErrorCode.INVALID_RESPONSE);
    expect(result.error.message).toContain('Invalid repo path');
  });

  it('should propagate fetch errors', async () => {
    installMockFetch(async () => {
      return new Response('Error', { status: 500 });
    });

    try {
      const fetcher = new GitHubFetcher();
      const result = await fetcher.fetchSeries('bitcoin/bitcoin');

      expect(result.ok).toBe(false);
    } finally {
      restoreFetch();
    }
  });
});

// =============================================================================
// Tests: createDemoGitHubData
// =============================================================================

describe('createDemoGitHubData', () => {
  it('should generate bitcoin data', () => {
    const data = createDemoGitHubData('bitcoin/bitcoin', 30);

    expect(data.length).toBe(31);

    const point = data[0];
    expect(point.eventTime).toBeDefined();
    expect(point.ingestTime).toBeDefined();
    expect(point.value).toBeDefined();
    expect(point.dailyBreakdown).toBeDefined();
    expect(point.dailyBreakdown!.length).toBe(7);
  });

  it('should generate different base commits for different repos', () => {
    const bitcoinData = createDemoGitHubData('bitcoin/bitcoin', 10);
    const linuxData = createDemoGitHubData('torvalds/linux', 10);

    const bitcoinAvg = bitcoinData.reduce((sum, p) => sum + p.value, 0) / bitcoinData.length;
    const linuxAvg = linuxData.reduce((sum, p) => sum + p.value, 0) / linuxData.length;

    expect(linuxAvg).toBeGreaterThan(bitcoinAvg);
  });

  it('should generate ethereum data', () => {
    const data = createDemoGitHubData('ethereum/go-ethereum', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate react data', () => {
    const data = createDemoGitHubData('facebook/react', 10);

    expect(data.length).toBeGreaterThan(0);
    expect(data[0].value).toBeGreaterThan(0);
  });

  it('should generate data for unknown repos', () => {
    const data = createDemoGitHubData('unknown/repo', 10);

    expect(data.length).toBeGreaterThan(0);
  });

  it('should have ascending timestamps', () => {
    const data = createDemoGitHubData('bitcoin/bitcoin', 30);

    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('daily breakdown should have reasonable distribution', () => {
    const data = createDemoGitHubData('bitcoin/bitcoin', 10);

    for (const point of data) {
      expect(point.dailyBreakdown).toBeDefined();
      expect(point.dailyBreakdown!.length).toBe(7);

      for (const dayCount of point.dailyBreakdown!) {
        expect(dayCount).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('should have positive values', () => {
    const data = createDemoGitHubData('bitcoin/bitcoin', 30);

    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(1);
    }
  });

  it('should handle zero weeks', () => {
    const data = createDemoGitHubData('bitcoin/bitcoin', 0);

    expect(data.length).toBe(1);
  });

  it('should handle large week counts', () => {
    const data = createDemoGitHubData('bitcoin/bitcoin', 100);

    expect(data.length).toBe(101);

    const avg = data.reduce((sum, p) => sum + p.value, 0) / data.length;
    expect(avg).toBeGreaterThan(0);
    expect(avg).toBeLessThanOrEqual(500);
  });

  it('case insensitive repo matching', () => {
    const data1 = createDemoGitHubData('BITCOIN/BITCOIN', 5);
    const data2 = createDemoGitHubData('bitcoin/bitcoin', 5);

    const avg1 = data1.reduce((sum, p) => sum + p.value, 0) / data1.length;
    const avg2 = data2.reduce((sum, p) => sum + p.value, 0) / data2.length;

    expect(avg1).toBeGreaterThan(10);
    expect(avg1).toBeLessThanOrEqual(100);
    expect(avg2).toBeGreaterThan(10);
    expect(avg2).toBeLessThanOrEqual(100);
  });
});

// =============================================================================
// Tests: Edge Cases (Headers & Auth)
// =============================================================================

describe('Edge Cases', () => {
  it('should include proper headers', async () => {
    let capturedHeaders: Headers | undefined;

    installMockFetch(async (url, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(capturedHeaders).toBeDefined();
      expect(capturedHeaders!.get('Accept')).toBe('application/vnd.github.v3+json');
      expect(capturedHeaders!.get('User-Agent')).toBe('D4DA/1.0');
    } finally {
      restoreFetch();
    }
  });

  it('should include auth header when token provided', async () => {
    let capturedHeaders: Headers | undefined;

    installMockFetch(async (url, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher('ghp_testtoken123');
      await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(capturedHeaders).toBeDefined();
      expect(capturedHeaders!.get('Authorization')).toBe('Bearer ghp_testtoken123');
    } finally {
      restoreFetch();
    }
  });

  it('should not include auth header without token', async () => {
    let capturedHeaders: Headers | undefined;

    installMockFetch(async (url, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      await fetcher.getCommitActivity('bitcoin', 'bitcoin');

      expect(capturedHeaders).toBeDefined();
      expect(capturedHeaders!.get('Authorization')).toBeNull();
    } finally {
      restoreFetch();
    }
  });

  it('fetchSeries URL should be correct', async () => {
    let capturedUrl: string | undefined;

    installMockFetch(async (url) => {
      capturedUrl = url.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    });

    try {
      const fetcher = new GitHubFetcher();
      await fetcher.fetchSeries('bitcoin/bitcoin');

      expect(capturedUrl).toBeDefined();
      expect(capturedUrl!).toContain('https://api.github.com/repos/bitcoin/bitcoin/stats/commit_activity');
    } finally {
      restoreFetch();
    }
  });
});
