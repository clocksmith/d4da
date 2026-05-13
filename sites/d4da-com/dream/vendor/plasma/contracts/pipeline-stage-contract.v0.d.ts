import type {
  ArtifactKind,
  ContentHash,
  ContextualArtifact
} from "./artifact-contract.v0";

export type PipelineStageContractVersion = "pipeline-stage-contract.v0";

export type PipelineStageTraceVersion = "pipeline-stage.v0";

export type StageSlot =
  | "context.perceive"
  | "intent.project"
  | "semantic.decompose"
  | "candidate.select"
  | "graph.compose"
  | "style.condition"
  | "target.materialize"
  | "target.validate"
  | "target.execute"
  | "target.render";

export type StageDecision = "accept" | "reject" | "error";

export interface StageArtifactRef {
  role: string;
  artifactKind: ArtifactKind;
  schemaRef: string;
  dataRef: string;
  hash: ContentHash;
}

export interface StageCapabilityRegistration {
  contractVersion: PipelineStageContractVersion;
  stageSlot: StageSlot;
  capabilityId: string;
  implementationRef: string;
  TinSchemaRef: string;
  ToutSchemaRef: string;
  boundaryPolicyRef?: string;
  conformanceBundle?: string;
  energySpec?: Record<string, unknown>;
}

export interface StageBoundaryTrace {
  schemaVersion: PipelineStageTraceVersion;
  stageSlot: StageSlot;
  stageId: string;
  implementationRef?: string;
  inputArtifacts: StageArtifactRef[];
  outputArtifacts: StageArtifactRef[];
  decision: StageDecision;
  reasons: string[];
  metrics?: Record<string, unknown>;
  provenance: {
    createdAt?: string;
    metadata?: Record<string, unknown>;
  };
}

export interface StageInvocation {
  contractVersion: PipelineStageContractVersion;
  stageSlot: StageSlot;
  stageId: string;
  inputArtifacts: ContextualArtifact[];
  runtimeContextRef?: string;
  policyHash?: ContentHash | string;
}

