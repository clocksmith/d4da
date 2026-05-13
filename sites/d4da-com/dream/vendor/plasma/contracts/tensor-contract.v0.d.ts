export type ContractVersion = "tensor-contract.v0";

export type Modality =
  | "text"
  | "vision"
  | "audio"
  | "graph"
  | "latent"
  | "scalar"
  | "mixed";

export type DType = "f32" | "f16" | "bf16" | "i32" | "u32" | "bool";

export type Layout = "contiguous" | "strided" | "ragged";

export type Device = "cpu" | "gpu";

export type ViolationSeverity = "info" | "warn" | "error";

export type Status = "ok" | "reject" | "error";

export interface ContextualTensor {
  schemaVersion: "tensor.v0";
  modality: Modality;
  dtype: DType;
  shape: number[];
  layout: Layout;
  device: Device;
  dataRef: string;
  maskRef?: string;
  metadata?: Record<string, unknown>;
  provenanceHash: string;
}

export interface EnergyTerms {
  local: number;
  consistency: number;
  policy: number;
  global: number;
}

export interface Violation {
  code: string;
  severity: ViolationSeverity;
  message: string;
}

export interface AtomTrace {
  atomId: string;
  atomType: string;
  step: number;
  inputHash: string;
  outputHash: string;
}

export interface AtomResult {
  Tout: ContextualTensor;
  epsilon: number;
  energyTerms: EnergyTerms;
  violations: Violation[];
  uncertainty: number; // [0,1]
  status: Status;
  trace: AtomTrace;
}

export interface EdgeStats {
  successCount: number;
  failCount: number;
  avgDeltaE: number;
  staleScore: number;
  lastUsedAt: string; // ISO timestamp, observational only
}

export interface GraphRef {
  graphId: string;
  edgeStats: Record<string, EdgeStats>;
}

export interface StopRuleConfig {
  epsilonStop: number;
  kStable: number;
  maxSteps: number;
  tieBreakOrder: Array<
    | "fewest_hard_violations"
    | "lowest_total_energy"
    | "earliest_step"
    | "lexicographic_state_hash"
  >;
}

export interface RuntimeContext {
  meshId: string;
  runId: string;
  globalStep: number;
  maxSteps: number;
  accumulatedEnergy: number;
  traceStack: string[];
  policyHash: string;
  topology: GraphRef;
  stopConfig?: StopRuleConfig;
}

export interface AtomCapability {
  readonly atomType: string;
  readonly capabilityId: string;
  run(Tin: ContextualTensor, Ctx: RuntimeContext): AtomResult;
}

export interface ConformanceBundle {
  schemaFixtureRef: string;
  determinismFixtureRef: string;
  energyFixtureRef: string;
  rejectFixtureRef: string;
  traceFixtureRef: string;
}

export interface CapabilityRegistration {
  atomType: string;
  capabilityId: string;
  implementationRef: string;
  TinSchemaRef: string;
  ToutSchemaRef: string;
  boundaryPolicyRef: string;
  conformanceBundle: ConformanceBundle;
}

export interface DecisionInput {
  stateHash: string;
  runId: string;
  policyHash: string;
  checkerId: string;
  checkerVersion: string;
}

export interface Receipt {
  kind: "accept";
  receiptId: string;
  issuedAt: string; // ISO timestamp
  checkerId: string;
  checkerVersion: string;
  policyHash: string;
  inputs: DecisionInput;
  admittedStateHash: string;
}

export interface RejectTrace {
  kind: "reject";
  traceId: string;
  issuedAt: string; // ISO timestamp
  checkerId: string;
  checkerVersion: string;
  policyHash: string;
  inputs: DecisionInput;
  failedConditions: string[];
  violations: Violation[];
}

export type BoundaryDecision = Receipt | RejectTrace;

export interface ConformanceResult {
  contractVersion: ContractVersion;
  atomType: string;
  capabilityId: string;
  passed: boolean;
  failures: string[];
}
