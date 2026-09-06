import type { SignedRecord } from '../lib/signed-record';

export const ROOM_SCHEMA = 'd4da.room/v1';
export const POLICY_SCHEMA = 'd4da.room-policy/v1';
export const STREAM_SCHEMA = 'd4da.stream-version/v1';
export const RUN_SCHEMA = 'd4da.forecast-run/v1';
export const RESULT_SCHEMA = 'd4da.forecast-result/v1';
export const REVIEW_SCHEMA = 'd4da.forecast-review/v1';
export const MODEL_SCHEMA = 'd4da.room-model/v1';

export interface RoomDefinition {
  id: string;
  title: string;
  question: string;
  owner: string;
  createdAt: string;
  forkOf: string | null;
  target: { streamId: string; unit: string; horizon: number; stepMs: number; season: number;
    outcomeRule: 'first-published'; };
}

export type RoomAction = 'read' | 'contribute' | 'review' | 'serve' | 'execute';
export interface RoomPolicy {
  roomId: string;
  epoch: number;
  previous: string | null;
  visibility: 'local' | 'public';
  members: { keyId: string; actions: RoomAction[] }[];
  publicRead: boolean;
  publicServe: boolean;
  allowJobs: boolean;
  createdAt: string;
  expiresAt: string;
  maxArtifactBytes: number;
  maxJobMs: number;
}

export interface DataRights {
  sourceUrl: string;
  licenseUrl: string;
  attribution: string;
  share: boolean;
  execute: boolean;
  derivatives: boolean;
  expiresAt: string | null;
}

export interface StreamDescriptor {
  id: string;
  name: string;
  kind: 'observation' | 'forecast' | 'scenario';
  unit: string;
  calendar: string;
  stepMs: number | null;
  dimensions: Record<string, string>;
  rights: DataRights;
}

export interface ObservationRevision {
  id: string;
  eventTime: string;
  value: string | null;
  quality: 'reported' | 'estimated' | 'missing' | 'retracted';
  sourceRelease: string | null;
  releasePrecision: 'instant' | 'day' | 'unknown';
  supersedes: string | null;
}

export interface ChunkManifest {
  hash: string;
  sizeBytes: number;
  chunks: { hash: string; sizeBytes: number }[];
  encoding: 'canonical-json' | 'doppler-pack';
}

export interface StreamVersion {
  roomId: string;
  policyHash: string;
  descriptor: StreamDescriptor;
  sequence: number;
  previous: string | null;
  manifest: ChunkManifest;
  publishedAt: string;
  sourceArtifactHash: string | null;
  sourceReleaseLabel: string | null;
  lineage?: StreamLineage;
}

export type StreamLineage = {
  kind: 'forecast'; sourceRoomRoot: string; runHash: string; resultHash: string;
  projection: 'median'; quantileLevels: number[];
} | {
  kind: 'scenario'; assumption: string; author: string; declaredAt: string;
  targetStreamId: string; timestamps: string[]; values: string[];
};

export interface ForecastCovariate {
  history: InputSnapshot;
  futureVersionHash: string;
  futureKind: 'forecast' | 'scenario';
  timestamps: string[];
  values: number[];
}

export interface ForecastExperiment {
  roomId: string;
  policyHash: string;
  createdAt: string;
  name: string;
  outputStreamId: string;
  targetStreamId?: string;
  model: ModelId;
  covariates: { historyStreamId: string; futureStreamId: string; kind: 'forecast' | 'scenario' }[];
  coalesceMs: number;
  maxBatches: number;
  maxCascadeDepth: number;
}

export interface Acquisition {
  versionHash: string;
  committedAt: string;
  receiver: string;
  via: 'source' | 'file' | 'peer';
  sourceArtifactHash?: string;
  sourceReleaseLabel?: string;
  sourceAcquisition?: { receiver: string; committedAt: string; via: 'source' | 'file' | 'peer' };
}

export interface InputSnapshot {
  streamId: string;
  versionHashes: string[];
  revisionIds: string[];
  timestamps: string[];
  values: number[];
  cutoff: string;
  cutoffMode: 'room-observed' | 'source-vintage';
  unit: string;
  conversion: 'decimal-to-float64/v1';
  excluded: { revisionId: string; reason: string }[];
}

export type ModelId = 'last-value' | 'seasonal-naive' | 'seasonal-regression' | 'chronos-bolt-tiny';
export interface ForecastRun {
  roomId: string;
  policyHash: string;
  issuedAt: string;
  snapshot: InputSnapshot;
  snapshotHash: string;
  model: ModelId;
  modelHash: string;
  runnerVersion: string;
  horizon: number;
  stepMs: number;
  season: number;
  quantiles: number[];
  scenario: number[] | null;
  updatePolicy: 'manual' | 'release';
  dependencies: string[];
  selection?: ModelSelection;
  conditioning?: { schema: 'd4da.ridge-covariates/v1'; covariates: ForecastCovariate[] };
  subscription?: { experimentHash: string; inputHeads: string[]; cascadeDepth: number; availability: DeclaredAvailability[] };
}

export interface DeclaredAvailability { versionHash: string; committedAt: string }

export interface SelectionPolicy {
  mode: 'fixed' | 'rolling' | 'admitted' | 'analog';
  window: number;
  evaluation: 'prospective' | 'retrospective';
}
export interface ModelSelection {
  schema: 'd4da.model-selection/v1';
  policy: SelectionPolicy;
  cutoff: string;
  policyHash: string;
  candidates: { model: ModelId; modelHash: string; score: number | null; samples: number }[];
  chosen: ModelId;
  cases: string[];
  historyHashes: string[];
  availableRecords: { runs: string[]; results: string[]; reviews: string[] };
  availability: DeclaredAvailability[];
  reason: string;
  decisionHash: string;
}

export interface ForecastOutput {
  timestamps: string[];
  point: number[];
  quantiles: number[][];
}

export interface ExecutionCosts {
  coordinationMs?: number;
  transferBytes?: number;
  controlBytes?: number;
  reviewMs?: number | null;
  durationMs: number;
  preparationMs: number;
  inputBytes: number;
  modelBytes: number;
  outputBytes: number;
  retries: number;
  replicas: number;
  verificationMs: number;
  relayBytes: number | null;
  energyJoules: number | null;
}

export interface ForecastResult {
  roomId: string;
  /** New results bind completion consent; older exports resolve it by time. */
  policyHash?: string;
  runHash: string;
  attemptId: string;
  completedAt: string;
  executor: string;
  execution: 'local' | 'peer';
  backend: string;
  output: ForecastOutput;
  costs: ExecutionCosts;
  acceptance: 'accepted';
  comparison: { referenceHash: string; maxAbsoluteError: number } | null;
  poolday: { assignmentHash: string; providerReceiptHash: string; acceptanceHash: string } | null;
  modelReceipt?: Record<string, unknown>;
}

export interface ForecastReview {
  roomId: string;
  policyHash: string;
  resultHash: string;
  outcomeVersion: string;
  outcomeRevision: string;
  actual: number;
  mae: number;
  pinball: number;
  covered: boolean;
  intervalWidth: number;
  decision: 'admitted' | 'rejected' | 'disputed' | 'revoked';
  reason: string;
  scope: { streamId: string; modelHash: string; horizon: number; executor: string };
  reviewedAt: string;
  expiresAt: string;
  supersedes: string | null;
  outcomeRuleConfirmed: boolean;
  evaluation: 'prospective' | 'retrospective';
}

export interface RoomState {
  experiments?: SignedRecord<ForecastExperiment>[];
  /** Original Poolday records, retained verbatim; no second provider ledger. */
  poolday?: import('@reploid/poolday-forecast').ForecastEpisode[];
  pooldayArtifacts?: ChunkManifest[];
  transfers?: SignedRecord<RoomTransfer>[];
  deliveries?: SignedRecord<RoomDelivery>[];
  quarantine?: { roomId: string; at: string; provider: string; expectedHash: string; observedHash: string; sizeBytes: number; retained: boolean }[];
  models?: SignedRecord<RoomModel>[];
  parentBundle?: ChunkManifest;
  room: SignedRecord<RoomDefinition>;
  policies: SignedRecord<RoomPolicy>[];
  versions: SignedRecord<StreamVersion>[];
  acquisitions: Acquisition[];
  runs: SignedRecord<ForecastRun>[];
  results: SignedRecord<ForecastResult>[];
  reviews: SignedRecord<ForecastReview>[];
  failures: { at: string; operation: string; reason: string; reference: string | null }[];
  outbox: { id: string; kind: 'version' | 'run' | 'result' | 'review' | 'policy' | 'experiment'; hash: string }[];
}

export interface RoomTransfer {
  roomId: string;
  policyHash: string;
  requestId: string;
  artifactHash: string;
  sizeBytes: number;
  provider: string;
  receiver: string;
  acceptedAt: string;
  durationMs: number;
}

export interface RoomDelivery {
  roomId: string;
  policyHash: string;
  manifestHash: string;
  sender: string;
  receiver: string;
  acceptedAt: string;
}

export interface RoomModel {
  roomId: string;
  policyHash: string;
  attachedAt: string;
  modelId: 'chronos-bolt-tiny';
  packRoot: string;
  envelopeDigest: string;
  files: { path: string; manifest: ChunkManifest }[];
  rights: DataRights;
}

export interface RoomBundle {
  schema: 'd4da.room-bundle/v1';
  state: RoomState;
  artifacts: { hash: string; bytes: string }[];
  completeness: 'full' | 'metadata-only';
}

export function validInstant(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

export function requireInstant(value: unknown): asserts value is string {
  if (!validInstant(value)) throw new Error('Invalid UTC instant');
}

export function requireHash(value: unknown): asserts value is `sha256:${string}` {
  if (typeof value !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(value)) throw new Error('Invalid digest');
}
