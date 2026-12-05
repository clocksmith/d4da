/**
 * Domain types for the D4DA Release Workbench:
 * point-in-time vintages, revision diffs, first-print scoring, and pre-release receipts.
 */

import type { SignedRecord } from '../../lib/signed-record';

export const CALL_SCHEMA = 'd4da.prerelease-call/v1';
export const RECEIPT_SCHEMA = 'd4da.prerelease-receipt/v1';

export type VintageKind =
  | 'archived-release'
  | 'captured-live'
  | 'latest-revised-baseline';

export type VintageOrigin =
  | 'specimen'
  | 'live-capture'
  | 'imported-archive'
  | 'context-spine';

export interface VintageObservation {
  readonly weekEnding: string;
  readonly value: number;
  readonly stockBcf?: number;
}

export interface VintageSnapshot {
  readonly id: string;
  readonly seriesId: string;
  readonly releaseDate: string;
  readonly releaseInstant: string;
  readonly label: string;
  readonly kind: VintageKind;
  readonly origin: VintageOrigin;
  readonly isPointInTime: boolean;
  /** Publisher's current reporting week, not a historical row. Set by server capture. */
  readonly issueWeek?: string;
  readonly captureTiming?: 'at-release' | 'late-observation';
  readonly sourceUrl: string;
  readonly sourceArtifactHash: string | null;
  readonly provenanceNote: string;
  readonly observations: readonly VintageObservation[];
}

export interface RevisionDelta {
  readonly weekEnding: string;
  readonly thenValue: number;
  readonly nowValue: number;
  readonly delta: number;
}

export interface VintageDiff {
  readonly thenId: string;
  readonly nowId: string;
  readonly added: readonly VintageObservation[];
  readonly revised: readonly RevisionDelta[];
  readonly unchangedCount: number;
}

export interface PreReleaseCallPayload {
  readonly seriesId: string;
  readonly targetWeek: string;
  readonly releaseCutoffAt: string;
  readonly point: number;
  readonly low: number;
  readonly high: number;
  readonly note: string;
  readonly noteCommitment?: string | null;
  readonly clientCreatedAt: string;
}

export interface PreReleaseReceiptPayload {
  readonly receiptId: string;
  readonly callRecordHash: string;
  readonly callIssuer: string;
  readonly seriesId: string;
  readonly targetWeek: string;
  readonly releaseCutoffAt: string;
  readonly receivedAt: string;
  readonly timing: 'pre-release';
  readonly externalAnchor: string | null;
}

export type { CanonicalReleaseSlot } from './eia-calendar';

export type ProofTier = 'server-receipt' | 'local-note' | 'specimen';

export interface ServerReceiptKeyEntry {
  readonly keyId: string;
  readonly publicKey: string;
  readonly status: 'active' | 'retired';
}

export interface ServerReceiptPublicKey {
  readonly keyId: string;
  readonly publicKey: string;
  readonly algorithm: string;
  readonly schema: string;
  readonly ephemeral?: boolean;
  readonly durable?: boolean;
  readonly backend?: string;
  readonly keys?: readonly ServerReceiptKeyEntry[];
}

export interface StoredCallRecord {
  readonly id: string;
  readonly proofTier: ProofTier;
  readonly verified: boolean;
  readonly proofSummary: string;
  readonly payload: PreReleaseCallPayload;
  readonly call?: SignedRecord<PreReleaseCallPayload>;
  readonly receipt?: SignedRecord<PreReleaseReceiptPayload>;
  readonly receiptIssuerPublicKey?: string;
  readonly localNote?: string;
  readonly localNoteSalt?: string;
}

export interface FirstPrintResolution {
  readonly targetWeek: string;
  readonly firstPrint: number;
  readonly firstPrintReleaseId: string;
  readonly firstPrintReleaseDate: string;
  readonly latestValue: number;
  readonly latestReleaseId: string;
  readonly latestReleaseDate: string;
  readonly revisionDelta: number;
}

export interface FirstPrintScore extends FirstPrintResolution {
  readonly point: number;
  readonly low: number;
  readonly high: number;
  readonly error: number;
  readonly absError: number;
  readonly covered: boolean;
}

export type RangeWindow = '12w' | '26w' | '1y' | 'all';

export interface ReleaseUrlState {
  readonly series: string;
  readonly releaseId: string | null;
  readonly compareId: string | null;
  readonly callId: string | null;
  readonly range: RangeWindow;
}
