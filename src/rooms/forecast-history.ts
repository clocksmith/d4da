import { canonicalize, digestRecord, verifyRecord } from '../lib/signed-record';
import { BaselineExecutor, validateOutput, validateRun } from './forecast';
import { allowed, authorityAt } from './policy';
import { snapshotVersions } from './room';
import type { RoomStore } from './store';
import { DOPPLER_PROFILE, forecastApplication } from './model';
import contract from './doppler-contract.json';
import { validateReview } from './review';
import { validateSelection } from './selection';
import { conditionedModelHash, validateConditioning } from './experiments';
import { requireExecutionInputs } from './execution-inputs';
import { RUN_SCHEMA, RESULT_SCHEMA, requireInstant, type RoomState } from './types';
import { validateForecastCosts } from '@reploid/poolday-forecast';
import { validateJobHistory, verifyPeerResult } from './job-history';

export async function validateHistory(state: RoomState, store?: RoomStore): Promise<void> {
  const episodes = await validateJobHistory(state);
  const hashes = new Set<string>();
  for (const run of state.runs) {
    if (hashes.has(run.recordHash) || !await verifyRecord(run, RUN_SCHEMA) || run.payload.roomId !== state.room.payload.id) throw new Error('Invalid run signature/identity');
    hashes.add(run.recordHash);
    const payload = run.payload;
    await validateRun(payload);
    requireExecutionInputs(state, payload, Date.parse(payload.issuedAt));
    const policyIndex = state.policies.findIndex(p => p.recordHash === payload.policyHash);
    if (policyIndex < 0 || !allowed(authorityAt(state, Date.parse(payload.issuedAt), payload.policyHash), run.issuer, 'contribute', Date.parse(payload.issuedAt)) ||
        canonicalize(payload.dependencies) !== canonicalize(payload.snapshot.versionHashes) ||
        payload.snapshot.conversion !== 'decimal-to-float64/v1' || !['room-observed', 'source-vintage'].includes(payload.snapshot.cutoffMode) ||
        !['manual', 'release'].includes(payload.updatePolicy)) throw new Error('Invalid frozen input authority/dependencies');
    const baseModel = payload.model === 'chronos-bolt-tiny' ? DOPPLER_PROFILE.identity.semanticRoot : await new BaselineExecutor().modelHash(payload.model);
    const expectedModel = payload.conditioning ? await conditionedModelHash(baseModel) : baseModel;
    if (payload.modelHash !== expectedModel) throw new Error('Unrecognized forecast implementation');
    const versions: RoomState['versions'] = [];
    for (const hash of payload.dependencies) {
      const version = state.versions.find(v => v.recordHash === hash);
      if (!version || version.payload.descriptor.id !== payload.snapshot.streamId || version.payload.descriptor.unit !== payload.snapshot.unit ||
          version.payload.descriptor.kind !== 'observation' || version.payload.publishedAt > payload.issuedAt ||
          version.payload.sequence !== versions.length + 1 ||
          (payload.snapshot.cutoffMode === 'room-observed' && version.payload.publishedAt > payload.snapshot.cutoff)) throw new Error('Missing, reordered or future run dependency');
      versions.push(version);
    }
    if (store && canonicalize(payload.snapshot) !== canonicalize(await snapshotVersions(versions, store,
      payload.snapshot.streamId, payload.snapshot.cutoff, payload.snapshot.cutoffMode))) throw new Error('Frozen input differs from the exact eligible revision selection');
  }
  for (const result of state.results) {
    if (hashes.has(result.recordHash) || !await verifyRecord(result, RESULT_SCHEMA) || result.payload.roomId !== state.room.payload.id) throw new Error('Invalid result signature/identity');
    hashes.add(result.recordHash);
    const payload = result.payload;
    const run = state.runs.find(r => r.recordHash === payload.runHash);
    if (!run) throw new Error('Result without a frozen run');
    requireInstant(payload.completedAt);
    requireExecutionInputs(state, run.payload, Date.parse(payload.completedAt));
    if (result.issuer !== run.issuer || !allowed(authorityAt(state, Date.parse(payload.completedAt), payload.policyHash),
      result.issuer, 'contribute', Date.parse(payload.completedAt))) throw new Error('Unauthorized forecast result contributor');
    if (payload.completedAt < run.payload.issuedAt || payload.acceptance !== 'accepted' ||
        !['local', 'peer'].includes(payload.execution) || (payload.execution === 'local' && payload.executor !== result.issuer)) throw new Error('Invalid execution attribution or chronology');
    validateOutput(run.payload, payload.output);
    if (payload.comparison !== null) {
      const reference = state.results.find(r => r.recordHash === payload.comparison?.referenceHash);
      if (!reference || reference.payload.runHash !== payload.runHash || reference.payload.completedAt > payload.completedAt) throw new Error('Comparison has no earlier result on the same frozen run');
      const maxAbsoluteError = Math.max(...payload.output.quantiles.flatMap((row, h) => row.map((value, q) => Math.abs(value - reference.payload.output.quantiles[h][q]))));
      if (maxAbsoluteError !== payload.comparison.maxAbsoluteError) throw new Error('Retained comparison error does not match its outputs');
    }
    validateForecastCosts(payload.costs);
    if (payload.execution === 'peer') await verifyPeerResult(state, result, episodes);
    else if (payload.poolday !== null || payload.modelReceipt?.assignmentHash != null) throw new Error('Local execution cannot claim a peer assignment');
    if (!payload.costs || ['durationMs', 'preparationMs', 'inputBytes', 'modelBytes', 'outputBytes', 'retries', 'replicas', 'verificationMs'].some(key => {
      const value = payload.costs[key as keyof typeof payload.costs]; return typeof value !== 'number' || !Number.isFinite(value) || value < 0;
    }) || payload.costs.replicas < 1) throw new Error('Invalid execution costs');
    if (run.payload.model === 'chronos-bolt-tiny') {
      const receipt = payload.modelReceipt;
      if (!receipt || receipt.schema !== 'doppler.pack-execution-receipt/v1' || receipt.operation !== 'forecast' ||
          canonicalize(receipt.pack) !== canonicalize(DOPPLER_PROFILE.identity) ||
          !DOPPLER_PROFILE.acceptedTargetPlanDigests.includes(String(receipt.targetPlanDigest))) throw new Error('Missing or unaccepted Doppler execution identity');
      const { receiptDigest, ...statement } = receipt;
      if (receiptDigest !== await digestRecord(statement)) throw new Error('Model execution receipt digest mismatch');
      const input = { application: forecastApplication(), context: run.payload.snapshot.values.slice(-contract.workload.contextLength),
        horizon: run.payload.horizon, assignmentHash: receipt.assignmentHash };
      const output = { horizon: run.payload.horizon, quantileLevels: run.payload.quantiles, layout: 'time-quantile', values: payload.output.quantiles.flat() };
      if (receipt.inputHash !== await digestRecord(input) || receipt.outputHash !== await digestRecord(output)) throw new Error('Model receipt does not bind the accepted forecast');
    }
  }
  const accepted = { ...state, reviews: [] as RoomState['reviews'] };
  for (const review of state.reviews) {
    if (hashes.has(review.recordHash)) throw new Error('Duplicate review');
    hashes.add(review.recordHash);
    await validateReview(accepted, review, store);
    accepted.reviews.push(review);
  }
  for (const run of state.runs) if (run.payload.selection) {
    for (const candidate of run.payload.selection.candidates) {
      const expected = candidate.model === 'chronos-bolt-tiny' ? DOPPLER_PROFILE.identity.semanticRoot : await new BaselineExecutor().modelHash(candidate.model);
      if (candidate.modelHash !== expected) throw new Error('Selection contains an unqualified candidate identity');
    }
    if (store) await validateSelection(state, store, run.payload);
  }
  if (store) for (const run of state.runs) await validateConditioning(state, store, run.payload);
}
