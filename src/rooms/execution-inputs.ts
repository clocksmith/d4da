import { rightsAllow } from './policy';
import type { ForecastRun, RoomState } from './types';

export function executionDependencies(run: ForecastRun): string[] {
  return [...new Set([...run.dependencies, ...(run.conditioning?.covariates ?? [])
    .flatMap(input => [...input.history.versionHashes, input.futureVersionHash])])];
}

/** Use the recorded time for historical validation, and current time before execution/acceptance. */
export function requireExecutionInputs(state: RoomState, run: ForecastRun, at = Date.now()): void {
  const versions = new Map(state.versions.map(version => [version.recordHash, version]));
  for (const hash of executionDependencies(run)) {
    const version = versions.get(hash);
    if (!version || Date.parse(version.payload.publishedAt) > at || !rightsAllow(version.payload.descriptor.rights, 'execute', at)) {
      throw new Error('Forecast input execution permission is not active at the execution boundary');
    }
  }
}
