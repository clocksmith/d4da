/**
 * GitHub API Fetcher
 *
 * Fetches repository statistics from GitHub REST API.
 * No auth required (60 requests/hour), with token (5000/hour).
 *
 * @see https://docs.github.com/en/rest/metrics/statistics
 */

import { sha256 } from '../../catalog/attestation';
import type { Hash, Timestamp } from '../../catalog/types';
import { hash, timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';

// =============================================================================
// Types
// =============================================================================

/** GitHub commit activity item (week of commits). */
interface GitHubCommitActivity {
  days: number[];   // Commits per day (Sun-Sat)
  total: number;    // Total commits in week
  week: number;     // Unix timestamp of week start
}

/** GitHub repository info. */
interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  created_at: string;
  updated_at: string;
  pushed_at: string;
}

/** Parsed time-series data point for commits. */
export interface CommitActivityPoint {
  eventTime: Timestamp;
  ingestTime: Timestamp;
  value: number;      // Weekly commit count
  dailyBreakdown?: number[];  // Daily breakdown (Sun-Sat)
}

/** Parsed time-series data point (alias). */
export type TimeSeriesPoint = CommitActivityPoint;

/** Fetch result with attestation data. */
export interface FetchResult {
  repo: string;
  points: CommitActivityPoint[];
  dataHash: Hash;
  fetchedAt: Timestamp;
  sourceUrl: string;
}

// =============================================================================
// GitHub Fetcher
// =============================================================================

/**
 * GitHub API client for fetching repository statistics.
 * Without auth: 60 requests/hour. With token: 5000/hour.
 */
export class GitHubFetcher {
  private readonly baseUrl = 'https://api.github.com';
  private token?: string;

  constructor(token?: string) {
    this.token = token;
  }

  private getHeaders(): HeadersInit {
    const headers: HeadersInit = {
      'Accept': 'application/vnd.github.v3+json',
      'User-Agent': 'D4DA/1.0',
    };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return headers;
  }

  /**
   * Fetch commit activity for a repository (52 weeks of data).
   * @param owner - Repository owner
   * @param repo - Repository name
   * @returns Result with commit activity or API error
   */
  async getCommitActivity(
    owner: string,
    repo: string
  ): Promise<Result<GitHubCommitActivity[], ApiError>> {
    const url = `${this.baseUrl}/repos/${owner}/${repo}/stats/commit_activity`;

    try {
      const response = await fetch(url, { headers: this.getHeaders() });

      // GitHub returns 202 if stats are being computed
      if (response.status === 202) {
        // Wait and retry once
        await new Promise(r => setTimeout(r, 2000));
        const retryResponse = await fetch(url, { headers: this.getHeaders() });
        if (!retryResponse.ok) {
          return err(apiError(
            ApiErrorCode.UNKNOWN,
            `GitHub API error after retry: ${retryResponse.status}`,
            { status: retryResponse.status, retryable: true }
          ));
        }
        const data = await retryResponse.json() as GitHubCommitActivity[];
        return ok(data);
      }

      if (!response.ok) {
        const isRateLimit = response.status === 403 || response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `GitHub API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as GitHubCommitActivity[];
      return ok(data);
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error instanceof Error ? error.message : 'Unknown error',
        { retryable: isNetworkError }
      ));
    }
  }

  /**
   * Fetch repository info.
   * @param owner - Repository owner
   * @param repo - Repository name
   * @returns Result with repo info or API error
   */
  async getRepoInfo(owner: string, repo: string): Promise<Result<GitHubRepo, ApiError>> {
    const url = `${this.baseUrl}/repos/${owner}/${repo}`;

    try {
      const response = await fetch(url, { headers: this.getHeaders() });

      if (!response.ok) {
        const isRateLimit = response.status === 403 || response.status === 429;
        const isNotFound = response.status === 404;
        return err(apiError(
          isRateLimit ? ApiErrorCode.RATE_LIMITED : isNotFound ? ApiErrorCode.NOT_FOUND : ApiErrorCode.UNKNOWN,
          `GitHub API error: ${response.status} ${response.statusText}`,
          { status: response.status, retryable: isRateLimit || response.status >= 500 }
        ));
      }

      const data = await response.json() as GitHubRepo;
      return ok(data);
    } catch (error) {
      const isNetworkError = error instanceof TypeError;
      return err(apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error instanceof Error ? error.message : 'Unknown error',
        { retryable: isNetworkError }
      ));
    }
  }

  /**
   * Fetch weekly commit activity for a repository.
   * @param owner - Repository owner
   * @param repo - Repository name
   * @returns Result with time series points or API error
   */
  async getWeeklyCommits(owner: string, repo: string): Promise<Result<CommitActivityPoint[], ApiError>> {
    const now = Date.now();

    const result = await this.getCommitActivity(owner, repo);

    if (!result.ok) {
      return result;
    }

    const points: CommitActivityPoint[] = result.value.map(week => ({
      eventTime: timestamp(week.week * 1000),
      ingestTime: timestamp(now),
      value: week.total,
      dailyBreakdown: week.days,
    }));

    // Sort by time ascending
    points.sort((a, b) => a.eventTime - b.eventTime);

    return ok(points);
  }

  /**
   * Fetch and hash a complete series for attestation.
   * @param repoPath - Repository path (owner/repo)
   * @returns Result with fetch result or API error
   */
  async fetchSeries(repoPath: string): Promise<Result<FetchResult, ApiError>> {
    const [owner, repo] = repoPath.split('/');
    if (!owner || !repo) {
      return err(apiError(
        ApiErrorCode.INVALID_RESPONSE,
        `Invalid repo path: ${repoPath}. Expected format: owner/repo`,
        { retryable: false }
      ));
    }

    const fetchedAt = timestamp(Date.now());
    const sourceUrl = `${this.baseUrl}/repos/${owner}/${repo}/stats/commit_activity`;

    const pointsResult = await this.getWeeklyCommits(owner, repo);

    if (!pointsResult.ok) {
      return pointsResult;
    }

    const points = pointsResult.value;

    // Compute hash of the data for attestation
    const dataForHash = JSON.stringify({
      repo: repoPath,
      points: points.map(p => ({ t: p.eventTime, v: p.value })),
    });
    const dataHash = await sha256(dataForHash);

    return ok({
      repo: repoPath,
      points,
      dataHash,
      fetchedAt,
      sourceUrl,
    });
  }
}

// =============================================================================
// Well-Known Repositories
// =============================================================================

/** Popular GitHub repositories (data feeds - any project). */
export const GITHUB_REPOS = {
  // Crypto
  BITCOIN: 'bitcoin/bitcoin',
  ETHEREUM: 'ethereum/go-ethereum',
  SOLANA: 'solana-labs/solana',

  // Web/JS
  REACT: 'facebook/react',
  VUE: 'vuejs/vue',
  NEXT_JS: 'vercel/next.js',
  TYPESCRIPT: 'microsoft/TypeScript',

  // Systems
  LINUX: 'torvalds/linux',
  RUST: 'rust-lang/rust',
  GO: 'golang/go',

  // Data
  DUCKDB: 'duckdb/duckdb',
  POSTGRES: 'postgres/postgres',

  // AI
  PYTORCH: 'pytorch/pytorch',
  TENSORFLOW: 'tensorflow/tensorflow',
  LANGCHAIN: 'langchain-ai/langchain',
} as const;

// =============================================================================
// Demo Data Generator
// =============================================================================

/**
 * Generate demo GitHub commit activity data for development.
 * Simulates realistic patterns with weekly variation.
 */
export function createDemoGitHubData(
  repoPath: string,
  weeks: number = 52
): CommitActivityPoint[] {
  const now = Date.now();
  const points: CommitActivityPoint[] = [];

  // Base activity varies by repo
  let baseCommits: number;
  switch (repoPath.toLowerCase()) {
    case 'bitcoin/bitcoin':
      baseCommits = 30;
      break;
    case 'ethereum/go-ethereum':
      baseCommits = 50;
      break;
    case 'facebook/react':
      baseCommits = 40;
      break;
    case 'torvalds/linux':
      baseCommits = 200;
      break;
    default:
      baseCommits = 25;
  }

  for (let i = weeks; i >= 0; i--) {
    const weekStart = now - i * 7 * 24 * 60 * 60 * 1000;
    const eventTime = timestamp(weekStart);

    // Weekly variation
    const variation = (Math.random() - 0.5) * baseCommits * 0.8;

    // Occasional low activity weeks (holidays, etc.)
    const lowActivity = Math.random() < 0.1 ? 0.3 : 1.0;

    const totalCommits = Math.max(1, Math.round((baseCommits + variation) * lowActivity));

    // Generate daily breakdown (less on weekends)
    const dailyBreakdown: number[] = [];
    let remaining = totalCommits;
    for (let day = 0; day < 7; day++) {
      const isWeekend = day === 0 || day === 6;
      const dayWeight = isWeekend ? 0.5 : 1.5;
      const dayCommits = Math.round(remaining * dayWeight / (7 - day));
      dailyBreakdown.push(Math.max(0, dayCommits));
      remaining -= dayCommits;
    }

    points.push({
      eventTime,
      ingestTime: timestamp(now),
      value: totalCommits,
      dailyBreakdown,
    });
  }

  return points;
}
