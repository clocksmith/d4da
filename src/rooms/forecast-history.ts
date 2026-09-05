import { canonicalize, digestRecord, verifyRecord } from '../lib/signed-record';
import { BaselineExecutor, validateOutput, validateRun } from './forecast';
import { allowed } from './policy';
import { readVersionRows } from './room';
import type { RoomStore } from './store';
import { DOPPLER_PROFILE, forecastApplication } from './model';
import contract from './doppler-contract.json';
import { validateReview } from './review';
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
    const policyIndex = state.policies.findIndex(p => p.recordHash === payload.policyHash);
    if (policyIndex < 0 || !allowed({ ...state, policies: state.policies.slice(0, policyIndex + 1) }, run.issuer, 'contribute', Date.parse(payload.issuedAt)) ||
        canonicalize(payload.dependencies) !== canonicalize(payload.snapshot.versionHashes) ||
        payload.snapshot.conversion !== 'decimal-to-float64/v1' || !['room-observed', 'source-vintage'].includes(payload.snapshot.cutoffMode) ||
        !['manual', 'release'].includes(payload.updatePolicy)) throw new Error('Invalid frozen input authority/dependencies');
    const expectedModel = payload.model === 'chronos-bolt-tiny' ? DOPPLER_PROFILE.identity.semanticRoot : await new BaselineExecutor().modelHash(payload.model);
    if (payload.modelHash !== expectedModel) throw new Error('Unrecognized forecast implementation');
    const revisions = new Map<string, { time: string; value: number; release: string | null }>();
    for (const hash of payload.dependencies) {
      const version = state.versions.find(v => v.recordHash === hash);
      if (!version || version.payload.descriptor.id !== payload.snapshot.streamId || version.payload.descriptor.unit !== payload.snapshot.unit ||
          version.payload.descriptor.kind !== 'observation' || version.payload.publishedAt > payload.issuedAt) throw new Error('Missing or future run dependency');
      if (store) for (const row of await readVersionRows(version, store)) if (row.value !== null) {
        revisions.set(row.id, { time: row.eventTime, value: Number(row.value), release: row.sourceRelease });
      }
    }
    if (store) for (const [i, id] of payload.snapshot.revisionIds.entries()) {
      const row = revisions.get(id);
      if (!row || row.time !== payload.snapshot.timestamps[i] || row.value !== payload.snapshot.values[i] ||
          (payload.snapshot.cutoffMode === 'source-vintage' && (!row.release || row.release > payload.snapshot.cutoff))) throw new Error('Frozen input differs from retained source revisions');
    }
  }
  for (const result of state.results) {
    if (hashes.has(result.recordHash) || !await verifyRecord(result, RESULT_SCHEMA) || result.payload.roomId !== state.room.payload.id) throw new Error('Invalid result signature/identity');
    hashes.add(result.recordHash);
    const payload = result.payload;
    const run = state.runs.find(r => r.recordHash === payload.runHash);
    if (!run) throw new Error('Result without a frozen run');
    requireInstant(payload.completedAt);
    if (payload.completedAt < run.payload.issuedAt || payload.acceptance !== 'accepted' ||
        !['local', 'peer'].includes(payload.execution) || (payload.execution === 'local' && payload.executor !== result.issuer)) throw new Error('Invalid execution attribution or chronology');
    validateOutput(run.payload, payload.output);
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
}
