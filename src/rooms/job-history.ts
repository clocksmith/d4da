import { verifyForecastEpisode, hashDopplerEvidence, type ForecastIntent } from '@reploid/poolday-forecast';
import { canonicalize, digestRecord, verifyRecord } from '../lib/signed-record';
import { allowed, authorityAt, currentPolicy, rightsAllow } from './policy';
import { pooldayModelFromArtifacts, pooldayRequest } from './poolday-model';
import { RUN_SCHEMA, type RoomState } from './types';
import { validateRun } from './forecast';

export async function requireJobDomain(state: RoomState, intent: ForecastIntent, now = Date.now(), live = true) {
  const domain = intent.body.domain;
  const run = state.runs.find(r => r.recordHash === domain.runHash);
  const index = state.policies.findIndex(p => p.recordHash === domain.policyHash);
  if (domain.roomId !== state.room.payload.id || domain.roomRoot !== state.room.recordHash || index < 0 || !run ||
      !await verifyRecord(run, RUN_SCHEMA, intent.fromPeerId) || run.payload.snapshotHash !== domain.snapshotHash ||
      run.payload.policyHash !== domain.policyHash || run.payload.model !== 'chronos-bolt-tiny') throw new Error('Peer job does not bind an authorized retained run');
  await validateRun(run.payload);
  const authority = authorityAt(state, now, domain.policyHash);
  const policy = currentPolicy(authority);
  if ((live && currentPolicy(state).recordHash !== domain.policyHash) || policy.payload.visibility !== 'public' ||
      intent.body.policy.maxJobMs > policy.payload.maxJobMs || !allowed(authority, intent.fromPeerId, 'contribute', now) ||
      intent.body.policy.providerIds.some(id => !allowed(authority, id, 'execute', now) || !allowed(authority, id, 'read', now))) {
    throw new Error('Complete job is outside current explicit room consent');
  }
  for (const hash of run.payload.dependencies) {
    const version = state.versions.find(v => v.recordHash === hash);
    if (!version || ['share', 'execute', 'derivatives'].some(use => !rightsAllow(version.payload.descriptor.rights,
      use as 'share' | 'execute' | 'derivatives', now))) throw new Error('Input rights do not permit this complete peer job');
  }
  const model = state.models?.find(m => m.payload.packRoot === run.payload.modelHash);
  if (!model || !rightsAllow(model.payload.rights, 'share', now) || !rightsAllow(model.payload.rights, 'execute', now)) throw new Error('Peer job lacks its permitted exact model');
  if (canonicalize(intent.body.generationConfig) !== canonicalize({ horizon: run.payload.horizon, quantiles: run.payload.quantiles,
    stepMs: run.payload.stepMs, lastObservation: run.payload.snapshot.timestamps.at(-1)! })) throw new Error('Peer configuration differs from the room run');
  return run;
}

export async function validateJobHistory(state: RoomState) {
  if (state.poolday !== undefined && (!Array.isArray(state.poolday) || state.poolday.length > 4096)) throw new Error('Unbounded peer execution history');
  const accepted = new Map<string, { episode: NonNullable<RoomState['poolday']>[number]; acceptanceHash: string }>();
  for (const episode of state.poolday ?? []) {
    const run = await requireJobDomain(state, episode.intent, Date.parse(episode.acceptance.acceptedAt), false);
    const model = await pooldayModelFromArtifacts(episode.intent.body.modelRequirements.executablePack.artifacts);
    for (const execution of episode.executions) if (canonicalize(execution.request) !== canonicalize(await pooldayRequest(run.payload, execution.assignment))) {
      throw new Error('Peer execution input differs from the retained frozen snapshot');
    }
    const result = await verifyForecastEpisode({ ...episode, expectedModel: model });
    if (accepted.has(result.acceptanceHash)) throw new Error('Duplicate peer acceptance');
    accepted.set(result.acceptanceHash, { episode, acceptanceHash: result.acceptanceHash });
  }
  return accepted;
}

export async function verifyPeerResult(state: RoomState, result: RoomState['results'][number],
  episodes: Awaited<ReturnType<typeof validateJobHistory>>) {
  const payload = result.payload;
  const episode = payload.poolday && episodes.get(payload.poolday.acceptanceHash)?.episode;
  if (!episode || result.issuer !== episode.intent.fromPeerId || episode.intent.body.domain.runHash !== payload.runHash ||
      payload.executor !== episode.executions[0].assignment.providerId || payload.completedAt < episode.acceptance.acceptedAt ||
      payload.poolday?.assignmentHash !== await hashDopplerEvidence(episode.executions[0].assignment) ||
      payload.poolday.providerReceiptHash !== episode.agreement.receiptHashes[0] ||
      canonicalize(payload.output) !== canonicalize(episode.executions[0].receipt.forecast.output) ||
      canonicalize(payload.modelReceipt) !== canonicalize(episode.executions[0].receipt.forecast.executionReceipt) ||
      payload.costs.replicas !== episode.executions.length) throw new Error('Room result differs from its accepted original Poolday records');
  for (const key of ['preparationMs', 'inputBytes', 'outputBytes', 'modelBytes'] as const) {
    if (payload.costs[key] !== episode.executions.reduce((sum, execution) => sum + execution.receipt.forecast.costs[key], 0)) {
      throw new Error('Aggregate peer costs differ from retained provider receipts: ' + key);
    }
  }
}
