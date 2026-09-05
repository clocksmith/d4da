import { hashDopplerEvidence, validateForecastModelContract, type ForecastModel, type ForecastAssignment, type ForecastRequest } from '@reploid/poolday-forecast';
import { digestRecord, parseCanonical } from '../lib/signed-record';
import { reconstruct } from './artifacts';
import { DOPPLER_INVENTORY, DOPPLER_PROFILE, forecastApplication } from './model';
import contract from './doppler-contract.json';
import type { ForecastRun } from './types';
import type { RoomStore } from './store';

/** The model pin comes from the exact local Pack, never from a peer advertisement. */
export async function pooldayModel(store: RoomStore): Promise<ForecastModel> {
  const file = DOPPLER_INVENTORY.files.find(f => f.path === 'pack.json');
  if (!file) throw new Error('Pinned Pack inventory missing');
  const pack: { artifacts: ForecastModel['executablePack']['artifacts'] } = JSON.parse(
    new TextDecoder().decode(await reconstruct(file.manifest, store)));
  return pooldayModelFromArtifacts(pack.artifacts);
}

export async function pooldayModelFromArtifacts(artifacts: ForecastModel['executablePack']['artifacts']): Promise<ForecastModel> {
  const model: ForecastModel = {
    modelId: 'chronos-bolt-tiny', modelHash: DOPPLER_PROFILE.identity.semanticRoot, manifestHash: DOPPLER_PROFILE.identity.envelopeDigest,
    workload: 'timeseries.forecast.v1', executionMode: 'complete_forecast', runtime: 'doppler', backend: 'browser-webgpu',
    executablePack: { ...DOPPLER_PROFILE.identity, requiredOperation: 'forecast',
      acceptedTargetPlanDigests: DOPPLER_PROFILE.acceptedTargetPlanDigests, artifacts },
    forecast: { contextLength: contract.workload.contextLength, maxHorizon: contract.workload.maximumHorizon,
      quantiles: [0.1, 0.5, 0.9], applicationDigest: await digestRecord(forecastApplication()),
      contractDigest: DOPPLER_PROFILE.application.applicationRevisionDigest },
  };
  const checked = validateForecastModelContract(model);
  if (!checked.ok || await hashDopplerEvidence(artifacts) !== model.executablePack.artifactClosureDigest) {
    throw new Error('Invalid qualified forecasting model: ' + checked.reasons.join('; '));
  }
  return model;
}

export async function pooldayRequest(run: ForecastRun, assignment: ForecastAssignment): Promise<ForecastRequest> {
  return { application: forecastApplication(), context: run.snapshot.values.slice(-contract.workload.contextLength),
    horizon: run.horizon, assignmentHash: await hashDopplerEvidence(assignment) };
}
