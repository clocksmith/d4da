export type DistributedComputeContractVersion = "distributed-compute-task.v0";
export type DerivedComputeExtensionVersion = "derived-compute-extension.v0";

export type HashAlgorithm = "sha256" | "blake3";

export type TransportKind =
  | "webrtc-datachannel"
  | "webtransport"
  | "tcp"
  | "local";

export type WebRtcChannelName =
  | "plasma-control"
  | "plasma-data"
  | "plasma-receipts";

export type ComputeMessageKind =
  | "hello"
  | "hello-ack"
  | "capability-advertisement"
  | "task-offer"
  | "task-accept"
  | "task-reject"
  | "chunk-assign"
  | "chunk-input"
  | "chunk-input-ack"
  | "chunk-progress"
  | "chunk-result"
  | "chunk-validate"
  | "validation-result"
  | "chunk-cancel"
  | "assembly-manifest"
  | "disagreement"
  | "heartbeat"
  | "error";

export type RuntimeSurface =
  | "browser-webgpu"
  | "node-webgpu"
  | "doe-webgpu"
  | "cpu-reference";

export type DeterminismClass =
  | "bit-exact"
  | "tolerance-bounded"
  | "replicated-quorum";

export type TaskKind =
  | "discrete-sim-batch"
  | "webgpu-kernel"
  | "tensor-tile"
  | "benchmark-workload"
  | "custom";

export type DType = "f32" | "f16" | "bf16" | "i32" | "u32" | "bool" | "bytes";

export type ChunkStatus = "accepted" | "rejected" | "error" | "timeout";

export type ValidationStatus = "accepted" | "rejected" | "inconclusive";

export interface ContentHash {
  algorithm: HashAlgorithm;
  value: string;
}

export interface ArtifactRef {
  refId: string;
  mediaType: string;
  byteLength: number;
  hash: ContentHash;
  uri?: string;
}

export interface WebGpuKernelRef {
  kernelId: string;
  wgslHash: ContentHash;
  entryPoint: string;
  pipelineLayoutHash?: ContentHash;
  bindGroupLayoutHash?: ContentHash;
  workgroupSize?: [number, number, number];
}

export type DerivedSourceKind =
  | "game-frame"
  | "replay-artifact"
  | "render-buffer"
  | "tensor-artifact"
  | "synthetic-fixture";

export type BufferAccessMode = "read-only" | "write-only" | "read-write";

export type BufferOwner = "renderer" | "compute" | "coordinator";

export type BufferLifetime = "single-dispatch" | "single-frame" | "task";

export type BufferRedactionMode = "none" | "zeroed" | "bucketed" | "hashed-only";

export type DerivedOutputClaim =
  | "advisory"
  | "display-only"
  | "science-candidate";

export interface DerivedComputeSource {
  sourceId: string;
  sourceKind: DerivedSourceKind;
  sourceArtifactHash: ContentHash;
  publicOnly: boolean;
  frameId?: string;
  frameIndex?: number;
  producerKernelId?: string;
  producerKernelHash?: ContentHash;
  redactionPolicyHash?: ContentHash;
}

export interface BufferRegionRef {
  regionId: string;
  owner: BufferOwner;
  access: BufferAccessMode;
  lifetime: BufferLifetime;
  redaction: BufferRedactionMode;
  byteOffset: number;
  byteLength: number;
  artifactRef?: string;
  tensorRef?: string;
  regionHash?: ContentHash;
}

export interface DerivedOutputBinding {
  outputId: string;
  claim: DerivedOutputClaim;
  sourceIds: string[];
  bufferRegionIds: string[];
  producerKernel: WebGpuKernelRef;
  outputHash: ContentHash;
  validation: ValidationPolicy;
}

export interface TensorRef {
  refId: string;
  dtype: DType;
  shape: number[];
  byteLength: number;
  hash: ContentHash;
  layout: "contiguous" | "strided" | "ragged";
  artifactRef: string;
  byteOffset?: number;
}

export interface NumericTolerancePolicy {
  dtype: DType;
  maxAbsDiff?: number;
  meanAbsDiff?: number;
  maxRelDiff?: number;
  maxUlpDiff?: number;
  sampleCount?: number;
}

export interface ValidationPolicy {
  determinismClass: DeterminismClass;
  minExecutions: number;
  minAgreeingExecutions: number;
  requireReferenceExecution: boolean;
  referenceRuntime?: RuntimeSurface;
  requiredTransport?: TransportKind;
  requirePeerSubassignment?: boolean;
  tolerance?: NumericTolerancePolicy;
  rejectOnAdapterMismatch?: boolean;
  rejectOnRuntimeMismatch?: boolean;
}

export interface DerivedComputeContract {
  contractVersion: DerivedComputeExtensionVersion;
  sources: DerivedComputeSource[];
  bufferRegions: BufferRegionRef[];
  outputs: DerivedOutputBinding[];
  policy: {
    noPrivateInputs: boolean;
    noRankedAuthority: boolean;
    requireSourceHash: boolean;
    requireRegionHash: boolean;
    allowSharedBuffers: boolean;
  };
}

export interface PeerIdentity {
  peerId: string;
  publicKeyRef?: string;
  trustTier: "unknown" | "known-peer" | "attested-runtime" | "coordinator";
}

export interface WebGpuAdapterInfo {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
  backend?: string;
  browser?: string;
  userAgentHash?: ContentHash;
  features: string[];
  limits: Record<string, number>;
}

export interface PeerCapability {
  peer: PeerIdentity;
  transports: TransportKind[];
  runtimeSurfaces: RuntimeSurface[];
  adapter?: WebGpuAdapterInfo;
  maxTaskBytes: number;
  maxChunkBytes: number;
  maxConcurrentChunks: number;
  supportedDTypes: DType[];
  lastCapabilityHash: ContentHash;
}

export interface ChunkRange {
  dimension: number;
  start: number;
  endExclusive: number;
}

export interface WorkChunk {
  chunkId: string;
  taskId: string;
  ordinal: number;
  inputTensorRefs: string[];
  outputTensorRef: string;
  ranges: ChunkRange[];
  dependencyChunkIds: string[];
  dispatch?: {
    workgroups: [number, number, number];
    workgroupSize?: [number, number, number];
  };
  expectedOutputHash?: ContentHash;
  chunkHash: ContentHash;
}

export interface PartitionPlan {
  partitionerId: string;
  partitionerVersion: string;
  partitionHash: ContentHash;
  chunks: WorkChunk[];
  assemblyOrder: string[];
}

export interface DistributedComputeTask {
  contractVersion: DistributedComputeContractVersion;
  taskId: string;
  taskKind: TaskKind;
  coordinator: PeerIdentity;
  policyHash: ContentHash;
  taskHash: ContentHash;
  inputArtifacts: ArtifactRef[];
  tensors: TensorRef[];
  kernel?: WebGpuKernelRef;
  partition: PartitionPlan;
  validation: ValidationPolicy;
  derived?: DerivedComputeContract;
  transport: {
    preferred: TransportKind;
    fallback: TransportKind[];
    ordered: boolean;
    reliable: boolean;
    maxMessageBytes: number;
  };
  deadlines: {
    assignmentTimeoutMs: number;
    executionTimeoutMs: number;
    validationTimeoutMs: number;
  };
}

export interface WebRtcSessionDescriptor {
  sessionId: string;
  coordinator: PeerIdentity;
  participant: PeerIdentity;
  taskId?: string;
  iceServersHash?: ContentHash;
  offerSdpHash?: ContentHash;
  answerSdpHash?: ContentHash;
  dataChannels: Array<{
    name: WebRtcChannelName;
    ordered: boolean;
    reliable: boolean;
    maxPacketLifeTime?: number;
    maxRetransmits?: number;
  }>;
  sessionHash: ContentHash;
  expiresAt: string;
}

export interface ComputeMessageEnvelope<T = unknown> {
  protocolVersion: "plasma-compute-webrtc.v0";
  messageId: string;
  kind: ComputeMessageKind;
  sessionId: string;
  taskId?: string;
  chunkId?: string;
  sender: PeerIdentity;
  sentAt: string;
  sequence: number;
  ackFor?: string;
  payloadHash: ContentHash;
  payload: T;
  signature?: string;
}

export interface HelloPayload {
  supportedProtocolVersions: ["plasma-compute-webrtc.v0", ...string[]];
  peer: PeerIdentity;
  nonce: string;
  capabilityHash?: ContentHash;
}

export interface HelloAckPayload {
  selectedProtocolVersion: "plasma-compute-webrtc.v0";
  accepted: boolean;
  reason?: string;
  nonce: string;
  peer: PeerIdentity;
}

export interface CapabilityAdvertisementPayload {
  capability: PeerCapability;
}

export interface TaskOfferPayload {
  task: DistributedComputeTask;
  requestedRole: "executor" | "validator" | "both";
}

export interface TaskAcceptPayload {
  taskId: string;
  role: "executor" | "validator" | "both";
  maxAcceptedChunks: number;
}

export interface TaskRejectPayload {
  taskId: string;
  reason:
    | "unsupported-contract"
    | "unsupported-runtime"
    | "capacity"
    | "policy"
    | "task-admission-failed";
  detail?: string;
}

export interface ChunkAssignPayload {
  assignment: ChunkAssignment;
  chunk: WorkChunk;
  inputArtifacts: ArtifactRef[];
  inputTensors: TensorRef[];
  kernel?: WebGpuKernelRef;
}

export interface ChunkInputPayload {
  assignmentId: string;
  chunkId: string;
  artifactRef: string;
  byteOffset: number;
  bytesBase64?: string;
  bytesHash: ContentHash;
  final: boolean;
}

export interface ChunkInputAckPayload {
  assignmentId: string;
  chunkId: string;
  artifactRef: string;
  acceptedBytesHash: ContentHash;
  receivedBytes: number;
  complete: boolean;
}

export interface ChunkProgressPayload {
  assignmentId: string;
  chunkId: string;
  phase: "queued" | "loading" | "executing" | "readback" | "hashing";
  progress01?: number;
}

export interface ChunkResultPayload {
  receipt: ExecutionReceipt;
}

export interface ChunkValidatePayload {
  task: DistributedComputeTask;
  chunk: WorkChunk;
  receipts: ExecutionReceipt[];
  referenceArtifact?: ArtifactRef;
}

export interface ValidationResultPayload {
  receipt: ValidationReceipt;
  disagreement?: DisagreementRecord;
}

export interface ChunkCancelPayload {
  taskId: string;
  chunkId: string;
  assignmentId?: string;
  reason: "timeout" | "rescheduled" | "task-cancelled" | "policy";
}

export interface AssemblyManifestPayload {
  assembly: AssemblyManifest;
}

export interface DisagreementPayload {
  disagreement: DisagreementRecord;
}

export interface HeartbeatPayload {
  observedSequence: number;
  inflightAssignments: string[];
  load01?: number;
}

export interface ErrorPayload {
  code:
    | "malformed-message"
    | "bad-signature"
    | "unknown-task"
    | "unknown-chunk"
    | "hash-mismatch"
    | "deadline-exceeded"
    | "internal-error";
  detail?: string;
}

export type ComputeMessagePayload =
  | HelloPayload
  | HelloAckPayload
  | CapabilityAdvertisementPayload
  | TaskOfferPayload
  | TaskAcceptPayload
  | TaskRejectPayload
  | ChunkAssignPayload
  | ChunkInputPayload
  | ChunkInputAckPayload
  | ChunkProgressPayload
  | ChunkResultPayload
  | ChunkValidatePayload
  | ValidationResultPayload
  | ChunkCancelPayload
  | AssemblyManifestPayload
  | DisagreementPayload
  | HeartbeatPayload
  | ErrorPayload;

export interface CoordinatorApi {
  createTask(input: {
    taskKind: TaskKind;
    inputArtifacts: ArtifactRef[];
    tensors: TensorRef[];
    kernel?: WebGpuKernelRef;
    validation: ValidationPolicy;
  }): DistributedComputeTask;
  offerTask(peer: PeerIdentity, task: DistributedComputeTask): ComputeMessageEnvelope<TaskOfferPayload>;
  assignChunk(peer: PeerIdentity, assignment: ChunkAssignment, chunk: WorkChunk): ComputeMessageEnvelope<ChunkAssignPayload>;
  issuePeerSubassignment(peer: PeerIdentity, subassignment: PeerSubassignment): ComputeMessageEnvelope<ChunkAssignPayload>;
  acceptExecutionReceipt(receipt: ExecutionReceipt): ValidationStatus;
  assemble(taskId: string): AssemblyManifest;
}

export interface ExecutorApi {
  advertiseCapability(): ComputeMessageEnvelope<CapabilityAdvertisementPayload>;
  acceptTask(task: DistributedComputeTask): ComputeMessageEnvelope<TaskAcceptPayload | TaskRejectPayload>;
  runChunk(assignment: ChunkAssignment, chunk: WorkChunk): Promise<ExecutionReceipt>;
}

export interface ValidatorApi {
  validateChunk(input: ChunkValidatePayload): Promise<ValidationReceipt>;
}

export interface ChunkAssignment {
  assignmentId: string;
  taskId: string;
  chunkId: string;
  peer: PeerIdentity;
  assignedAt: string;
  expiresAt: string;
  assignmentHash: ContentHash;
}

export type PeerSubassignmentStatus =
  | "issued"
  | "accepted"
  | "rejected"
  | "expired"
  | "cancelled";

export interface PeerSubassignment {
  peerAssignmentId: string;
  parentAssignmentId: string;
  pairId: string;
  requestId: string;
  requester: PeerIdentity;
  peer: PeerIdentity;
  taskId: string;
  chunkId: string;
  chunkHash: ContentHash;
  inputHash: ContentHash;
  createdAt: string;
  expiresAt: string;
  status: PeerSubassignmentStatus;
  outputHash?: ContentHash;
  peerReceiptHash?: ContentHash;
  peerAssignmentHash: ContentHash;
}

export interface RuntimeObservation {
  runtimeSurface: RuntimeSurface;
  adapter?: WebGpuAdapterInfo;
  implementationId?: string;
  implementationVersion?: string;
  clockSource: "local-monotonic" | "coordinator" | "unknown";
}

export interface DerivedExecutionEvidence {
  contractVersion: DerivedComputeExtensionVersion;
  sourceHashes: Record<string, ContentHash>;
  bufferRegionHashes: Record<string, ContentHash>;
  outputHashes: Record<string, ContentHash>;
  producerKernelHashes: Record<string, ContentHash>;
  redactionPolicyHash?: ContentHash;
  gameVisibleOutputHash?: ContentHash;
  derivedOutputHash?: ContentHash;
}

export interface ExecutionReceipt {
  receiptVersion: "execution-receipt.v0";
  receiptId: string;
  taskId: string;
  chunkId: string;
  assignmentId: string;
  peerSubassignmentId?: string;
  peer: PeerIdentity;
  runtime: RuntimeObservation;
  startedAt: string;
  completedAt: string;
  inputHash: ContentHash;
  outputHash?: ContentHash;
  peerReceiptHash?: ContentHash;
  outputArtifact?: ArtifactRef;
  traceHash: ContentHash;
  derived?: DerivedExecutionEvidence;
  status: ChunkStatus;
  errorCode?: string;
  metrics: {
    computeMs?: number;
    transferInBytes: number;
    transferOutBytes: number;
  };
  signature?: string;
}

export interface ValidationReceipt {
  receiptVersion: "validation-receipt.v0";
  receiptId: string;
  taskId: string;
  chunkId: string;
  validator: PeerIdentity;
  validationStatus: ValidationStatus;
  comparedReceiptIds: string[];
  acceptedReceiptId?: string;
  tolerance?: NumericTolerancePolicy;
  maxObservedAbsDiff?: number;
  meanObservedAbsDiff?: number;
  disagreementRecordId?: string;
  validationHash: ContentHash;
  signature?: string;
}

export interface DisagreementRecord {
  disagreementRecordId: string;
  taskId: string;
  chunkId: string;
  receiptIds: string[];
  reason:
    | "hash-mismatch"
    | "tolerance-exceeded"
    | "runtime-mismatch"
    | "adapter-mismatch"
    | "timeout"
    | "malformed-receipt";
  evidenceHashes: ContentHash[];
  recordedAt: string;
}

export interface AssemblyManifest {
  manifestVersion: "assembly-manifest.v0";
  taskId: string;
  taskHash: ContentHash;
  partitionHash: ContentHash;
  acceptedChunks: Array<{
    chunkId: string;
    executionReceiptId: string;
    validationReceiptId: string;
    outputHash: ContentHash;
  }>;
  rejectedChunks: Array<{
    chunkId: string;
    reason: string;
  }>;
  outputArtifact?: ArtifactRef;
  outputHash?: ContentHash;
  assemblyHash: ContentHash;
  status: "complete" | "partial" | "failed";
}

export interface DistributedComputeReplayBundle {
  bundleVersion: "distributed-compute-replay-bundle.v0";
  task: DistributedComputeTask;
  assignments: ChunkAssignment[];
  peerSubassignments: PeerSubassignment[];
  executionReceipts: ExecutionReceipt[];
  validationReceipts: ValidationReceipt[];
  disagreements: DisagreementRecord[];
  assembly: AssemblyManifest;
  bundleHash: ContentHash;
}
