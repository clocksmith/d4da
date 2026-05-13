export type ArtifactContractVersion = "artifact-contract.v0";

export type HashAlgorithm = "sha256" | "blake3";

export type ArtifactKind =
  | "text"
  | "vision"
  | "audio"
  | "graph"
  | "json"
  | "tensor"
  | "render-spec"
  | "effect-plan"
  | "receipt"
  | "trace"
  | "binary"
  | "mixed";

export type ArtifactStatus = "ok" | "reject" | "error";

export interface ContentHash {
  algorithm: HashAlgorithm;
  value: string;
}

export interface ArtifactProvenance {
  createdAt?: string;
  source?: string;
  stageSlot?: string;
  inputHashes?: ContentHash[];
  policyHash?: ContentHash | string;
  runtime?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface ContextualArtifact {
  schemaVersion: "artifact.v0";
  artifactKind: ArtifactKind;
  schemaRef: string;
  dataRef: string;
  hash: ContentHash;
  mediaType?: string;
  byteLength?: number;
  metadata?: Record<string, unknown>;
  provenance: ArtifactProvenance;
}

export interface StageInput {
  contractVersion: ArtifactContractVersion;
  stageSlot: string;
  inputArtifacts: ContextualArtifact[];
  runtimeContextRef?: string;
  policyHash?: ContentHash | string;
}

export interface StageOutput {
  contractVersion: ArtifactContractVersion;
  stageSlot: string;
  outputArtifacts: ContextualArtifact[];
  status: ArtifactStatus;
  uncertainty?: number;
  energyTerms?: {
    local: number;
    consistency: number;
    policy: number;
    global: number;
  };
  violations?: Array<{
    code: string;
    severity: "info" | "warn" | "error";
    message: string;
  }>;
}

export interface ArtifactReceipt {
  kind: "accept";
  receiptId: string;
  issuedAt: string;
  checkerId: string;
  checkerVersion: string;
  policyHash: ContentHash | string;
  stageSlot: string;
  inputHashes: ContentHash[];
  outputHashes: ContentHash[];
}

export interface ArtifactRejectTrace {
  kind: "reject";
  traceId: string;
  issuedAt: string;
  checkerId: string;
  checkerVersion: string;
  policyHash: ContentHash | string;
  stageSlot: string;
  inputHashes: ContentHash[];
  failedConditions: string[];
  violations: Array<{
    code: string;
    severity: "info" | "warn" | "error";
    message: string;
  }>;
}

export type ArtifactBoundaryDecision = ArtifactReceipt | ArtifactRejectTrace;
