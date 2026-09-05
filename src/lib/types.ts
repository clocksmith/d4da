/**
 * Core domain types for the D4DA substrate.
 * This file intentionally contains zero runtime logic; it is the contract
 * that every subsequent layer (DB, renderer, query engine) must satisfy.
 */

/** Uniquely identifies a metric stream (e.g., "coingecko:btc_usd"). */
export type SeriesId = string;

/** Semantic tags used for discovery and filtering. */
export type Tag = string;

/** Top-level point in a bi-temporal series. */
export interface BiTemporalPoint {
  /** When the event occurred in the real world (Unix ms). */
  eventTime: number;
  /** When the system observed/ingested the event (Unix ms). */
  ingestTime: number;
  /** Numeric magnitude of the signal. */
  value: number;
  /** Proven publisher release instant; absent means unknown, never event time. */
  sourceReleaseTime?: number | null;
  /** Retraction removes the observation from subsequent views, not old ones. */
  retracted?: boolean;
  /** Optional metadata for provenance / annotations. */
  metadata?: Record<string, unknown>;
}

export interface SeriesQueryOptions {
  start?: number;
  end?: number;
  limit?: number;
  knowledgeCutoff?: number;
  cutoffMode?: 'room-observed' | 'source-vintage';
}

/** Continuous quantitative time series (temperature, price, etc.). */
export interface TimeSeries {
  id: SeriesId;
  name: string;
  unit?: string;
  tags?: Tag[];
  points: BiTemporalPoint[];
  /** Source descriptor (API name, recipe id, etc.). */
  source?: string;
}

/** Discrete events rendered as markers on the timeline. */
export interface TimelineEvent {
  id: string;
  label: string;
  timestamp: number;
  severity?: 'info' | 'warning' | 'critical';
  metadata?: Record<string, unknown>;
}

/** Boolean states that span a duration (e.g., recession bands). */
export interface TimelineRegion {
  id: string;
  label: string;
  start: number;
  end: number;
  palette?: string;
  metadata?: Record<string, unknown>;
}

/** Commandstream AST skeleton - refined in later phases. */
export interface QueryAST {
  sources: Array<{ id: SeriesId; alias?: string }>;
  operations: Array<
    | { type: 'asof_join'; left: string; right: string; toleranceMs?: number }
    | { type: 'normalize'; target: string; method: 'zscore' | 'minmax' }
    | { type: 'lag'; target: string; offsetMs: number }
  >;
  render?: {
    series?: string[];
    events?: string[];
    regions?: string[];
  };
}

/** Validation result helper for the Intent layer. */
export interface ValidationResult {
  valid: boolean;
  errors?: string[];
}
