import { openPack, createForecastProgramFactory } from 'doppler-gpu';
import type { DopplerPack } from 'doppler-gpu/pack';
import { canonicalize, digestBytes } from '../lib/signed-record';
import { reconstruct } from './artifacts';
import { DOPPLER_INVENTORY, DOPPLER_PROFILE, forecastApplication } from './model';
import contract from './doppler-contract.json';
import type { RoomStore } from './store';
import { validateOutput, validateRun, type ForecastExecutor } from './forecast';
import type { ExecutionCosts, ForecastOutput, ForecastRun, ModelId } from './types';

type Checkpoint = { sequence: number; digest: string | null };
type DopplerRuntimeSession = Awaited<ReturnType<typeof openPack>>;

export class DopplerExecutor implements ForecastExecutor {
  private session: DopplerRuntimeSession | null = null;
  private device: GPUDevice | null = null;
  private connection: Promise<IDBDatabase> | null = null;
  private expiresAt = 0;
  constructor(private store: RoomStore) {}
  async modelHash(model: ModelId) {
    if (model !== 'chronos-bolt-tiny') throw new Error('Doppler model is not declared');
    return DOPPLER_PROFILE.identity.semanticRoot;
  }
  private async database() {
    this.connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('d4da-doppler-release-checkpoints-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('checkpoints');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.connection;
  }
  private async checkpoint(next?: Checkpoint): Promise<Checkpoint> {
    const db = await this.database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('checkpoints', next ? 'readwrite' : 'readonly');
      const objectStore = tx.objectStore('checkpoints');
      const key = DOPPLER_PROFILE.application.applicationId + ':' + Object.keys(DOPPLER_PROFILE.trustedSigners)[0];
      const request = objectStore.get(key);
      let result: Checkpoint = { sequence: 0, digest: null };
      let failure: Error | null = null;
      request.onsuccess = () => {
        result = request.result ?? result;
        if (next) {
          if (next.sequence < result.sequence || (next.sequence === result.sequence && next.digest !== result.digest)) {
            failure = new Error('Release checkpoint rollback/fork'); tx.abort(); return;
          }
          result = next; objectStore.put(next, key);
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('Release checkpoint persistence failed'));
    });
  }
  private async read(path: string): Promise<Uint8Array> {
    const file = DOPPLER_INVENTORY.files.find(f => f.path === path);
    if (!file) throw new Error('Artifact outside the pinned model inventory');
    return reconstruct(file.manifest, this.store);
  }
  private async load(): Promise<void> {
    if (this.session?.loaded) return;
    if (!navigator.gpu) throw new Error('Doppler forecasting needs WebGPU on this host');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('No available WebGPU adapter');
    const device = await adapter.requestDevice();
    this.device = device;
    try {
      const pack = JSON.parse(new TextDecoder().decode(await this.read('pack.json'))) as DopplerPack;
      if (pack.semanticRoot !== DOPPLER_PROFILE.identity.semanticRoot) throw new Error('Unexpected model Pack');
      const releaseEvents = JSON.parse(new TextDecoder().decode(await this.read('release-events.json')));
      this.session = await openPack(pack, {
        trustedSigners: DOPPLER_PROFILE.trustedSigners,
        artifactStore: { readArtifact: async artifact => {
          const bytes = await this.read(artifact.path);
          if (bytes.length !== artifact.sizeBytes || await digestBytes(bytes) !== artifact.hash) throw new Error('Pack artifact custody mismatch');
          return bytes;
        } },
        device: { getDevice: () => device, getProfile: () => ({ surface: 'browser-webgpu',
          hasF16: device.features.has('shader-f16'), hasSubgroups: device.features.has('subgroups'), maxBufferSize: device.limits.maxBufferSize }) },
        programFactory: createForecastProgramFactory(device),
        session: { releaseEvents, releaseTrustedSigners: DOPPLER_PROFILE.trustedSigners,
          acceptedTargetPlanDigests: DOPPLER_PROFILE.acceptedTargetPlanDigests,
          releasePolicy: { now: new Date().toISOString(), minimumSequence: DOPPLER_PROFILE.minimumSequence, checkpoint: await this.checkpoint() },
          persistReleaseCheckpoint: async value => { await this.checkpoint(value); } },
      });
      this.expiresAt = Date.parse(releaseEvents.at(-1).expiresAtUtc);
    } catch (error) { device.destroy(); this.device = null; throw error; }
  }
  async execute(run: ForecastRun, signal?: AbortSignal, binding?: { assignmentHash: string }) {
    await validateRun(run);
    if (run.modelHash !== await this.modelHash(run.model)) throw new Error('Frozen model identity differs from the application pin');
    if (signal?.aborted) throw new Error('Forecast cancelled');
    const preparationStart = performance.now();
    await this.load();
    if (!(this.expiresAt > Date.now())) throw new Error('The model release has expired; acquire an authorized release update');
    const preparationMs = performance.now() - preparationStart;
    if (signal?.aborted) throw new Error('Forecast cancelled');
    const start = performance.now();
    const result = await this.session!.forecast({ application: forecastApplication(),
      context: run.snapshot.values.slice(-contract.workload.contextLength), horizon: run.horizon, assignmentHash: binding?.assignmentHash ?? null, signal });
    if (canonicalize(result.quantileLevels) !== canonicalize(run.quantiles)) throw new Error('Model quantiles differ from frozen run');
    const last = Date.parse(run.snapshot.timestamps.at(-1)!);
    const quantiles = Array.from({ length: run.horizon }, (_, h) => result.values.slice(h * run.quantiles.length, (h + 1) * run.quantiles.length));
    const output: ForecastOutput = { timestamps: quantiles.map((_, h) => new Date(last + (h + 1) * run.stepMs).toISOString()),
      point: quantiles.map(q => q[run.quantiles.indexOf(0.5)]), quantiles };
    validateOutput(run, output);
    const costs: ExecutionCosts = { durationMs: performance.now() - start, preparationMs,
      inputBytes: run.snapshot.values.length * 8, modelBytes: DOPPLER_INVENTORY.files.reduce((sum, f) => sum + f.manifest.sizeBytes, 0),
      outputBytes: new TextEncoder().encode(canonicalize(output)).length, retries: 0, replicas: 1, verificationMs: 0,
      relayBytes: 0, energyJoules: null };
    return { output, backend: 'doppler-pack/browser-webgpu', costs, modelReceipt: result.receipt };
  }
  async close() {
    try { await this.session?.close(); } finally { this.device?.destroy(); this.session = null; this.device = null; }
  }
}
