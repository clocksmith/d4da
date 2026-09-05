import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { acceptForecastAgreement, PEER_MESSAGE_TYPES } from '@reploid/poolday-forecast';
import { canonicalize, createSigningIdentity, digestRecord, signRecord } from '../../lib/signed-record';
import { makeArtifact, reconstruct } from '../artifacts';
import { csvDescriptor, parseSeriesCsv } from '../csv';
import { baselineForecast, validateForecastHistory, type ForecastExecutor } from '../forecast';
import { validateJobHistory } from '../job-history';
import { RoomJobs } from '../jobs';
import { DOPPLER_INVENTORY, DOPPLER_PROFILE, forecastApplication } from '../model';
import type { RoomTransport } from '../peer-wire';
import { currentPolicy } from '../policy';
import { pooldayModel } from '../poolday-model';
import { RoomService } from '../room';
import { MemoryRoomStore } from '../store';
import { MODEL_SCHEMA } from '../types';

// Real signing, routing, receipt validation and room commits. The executor below
// is deliberately synthetic: these tests do not establish Doppler/GPU execution.
vi.mock('../worker-executor', async () => {
  const { DOPPLER_PROFILE } = await import('../model');
  return { WorkerForecastExecutor: class {
    async modelHash() { return DOPPLER_PROFILE.identity.semanticRoot; }
    close() {}
  } };
});

class Link implements RoomTransport {
  other!: Link;
  listeners = new Set<(peer: string, data: string | ArrayBuffer) => void>();
  intercept: ((data: string | ArrayBuffer) => boolean) | null = null;
  constructor(readonly peerId: string) {}
  peers() { return [this.other.peerId]; }
  bufferedBytes() { return 0; }
  deliver(data: string | ArrayBuffer) { for (const listener of this.other.listeners) listener(this.peerId, data); }
  send(_peer: string, data: string | ArrayBuffer) {
    if (!this.intercept?.(data)) queueMicrotask(() => this.deliver(data)); return true;
  }
  subscribe(listener: (peer: string, data: string | ArrayBuffer) => void) {
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  }
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 2000; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 2)); }
  throw new Error('Job test did not reach its controlled boundary');
}
const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0)) close(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function fixture() {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-05T12:00:00.000Z'));
  const store = new MemoryRoomStore();
  const owner = new RoomService(store, await createSigningIdentity()), provider = new RoomService(store, await createSigningIdentity());
  const descriptor = csvDescriptor('jobs.csv', 'count', 86400000, true, 'urn:test:permitted');
  const room = await owner.create({ title: 'Jobs', question: 'Next value?', target: { streamId: descriptor.id,
    unit: 'count', horizon: 1, season: 7, stepMs: 86400000, outcomeRule: 'first-published' } });
  const id = room.room.payload.id;
  await owner.setPolicy(id, { ...currentPolicy(room).payload, visibility: 'public', publicRead: true,
    publicServe: true, allowJobs: true, members: [{ keyId: provider.identity.keyId, actions: ['read', 'execute'] }] });
  await owner.publish(id, descriptor, parseSeriesCsv('date,value\n' + Array.from({ length: 14 }, (_, i) =>
    `2026-08-${String(i + 1).padStart(2, '0')},${20 + i}`).join('\n')));
  // npm ci / prepare:rooms reconstructs this exact retained Pack manifest.
  const bytes = new Uint8Array(await readFile(new URL('../../../public/forecast-models/chronos-bolt-tiny-direct/pack.json', import.meta.url)));
  const artifact = await makeArtifact(bytes, 'doppler-pack');
  expect(artifact.manifest.hash).toBe(DOPPLER_INVENTORY.files.find(file => file.path === 'pack.json')!.manifest.hash);
  await owner.mutate(id, async state => {
    const { schema: _schema, ...inventory } = DOPPLER_INVENTORY;
    state.models = [await signRecord(MODEL_SCHEMA, { ...inventory, roomId: id, policyHash: currentPolicy(state).recordHash,
      attachedAt: new Date().toISOString() }, owner.identity)];
  }, { artifacts: artifact.artifacts });
  const model = await pooldayModel(store);
  let executions = 0;
  const executor: ForecastExecutor & { close(): void } = {
    async modelHash() { return DOPPLER_PROFILE.identity.semanticRoot; }, close() {},
    async execute(run, signal, binding) {
      signal?.throwIfAborted(); executions++;
      const output = baselineForecast({ ...run, model: 'last-value' });
      const statement = { schema: 'doppler.pack-execution-receipt/v1', operation: 'forecast', pack: DOPPLER_PROFILE.identity,
        targetPlanDigest: DOPPLER_PROFILE.acceptedTargetPlanDigests[0],
        artifactReceipts: model.executablePack.artifacts.map(({ artifactId, hash, sizeBytes }) => ({ artifactId, hash, sizeBytes })),
        assignmentHash: binding!.assignmentHash,
        inputHash: await digestRecord({ application: forecastApplication(), context: run.snapshot.values,
          horizon: run.horizon, assignmentHash: binding!.assignmentHash }),
        outputHash: await digestRecord({ horizon: run.horizon, quantileLevels: run.quantiles, layout: 'time-quantile', values: output.quantiles.flat() }) };
      return { output, backend: 'synthetic-protocol-test', modelReceipt: { ...statement, receiptDigest: await digestRecord(statement) },
        costs: { preparationMs: 1, durationMs: 2, inputBytes: 112, outputBytes: 24, modelBytes: 0, replicas: 1,
          retries: 0, verificationMs: 0, relayBytes: null, energyJoules: null } };
    },
  };
  const requesterLink = new Link('requester'), providerLink = new Link('provider');
  requesterLink.other = providerLink; providerLink.other = requesterLink;
  const custody = { metrics: { acceptedBytes: 0, sentBytes: 0, rejectedContributions: 0, retries: 0, verificationMs: 0, relayBytes: null },
    enable: async () => {}, sync: async () => owner.get(id) };
  const requester = new RoomJobs(owner, requesterLink, custody), worker = new RoomJobs(provider, providerLink, custody, () => executor);
  cleanup.push(() => { requester.close(); worker.close(); });
  await worker.provide(id, true);
  await until(() => requester.providers.has(provider.identity.keyId));
  return { id, store, owner, provider, requester, worker, requesterLink, model, executions: () => executions };
}

describe('complete-job acceptance boundaries', () => {
  it('binds aggregate costs and preserves acceptance before, but not after, a known revocation', async () => {
    const f = await fixture();
    await f.requester.run(f.id, [f.provider.identity.keyId], 1);
    const accepted = await f.owner.get(f.id);
    await validateForecastHistory(accepted, f.store);
    expect(f.executions()).toBe(1);
    const forged = structuredClone(accepted);
    forged.results[0] = await signRecord(forged.results[0].schema, { ...forged.results[0].payload,
      costs: { ...forged.results[0].payload.costs, modelBytes: 123 } }, f.owner.identity);
    await expect(validateForecastHistory(forged, f.store)).rejects.toThrow(/Aggregate peer costs/);
    vi.setSystemTime(new Date('2026-09-05T12:00:01.000Z'));
    await f.owner.setPolicy(f.id, { ...currentPolicy(accepted).payload, allowJobs: false, members: [] });
    const revoked = await f.owner.get(f.id);
    await validateJobHistory(revoked);
    vi.setSystemTime(new Date('2026-09-05T12:00:02.000Z'));
    const episode = revoked.poolday![0];
    const later = await acceptForecastAgreement({ identity: f.owner.identity, ...episode, expectedModel: f.model });
    revoked.poolday![0] = { ...episode, acceptance: later.acceptance, agreement: later.agreement };
    await expect(validateJobHistory(revoked)).rejects.toThrow(/permission was not in force/);
  });

  it('does not commit acceptance when cancelled during the final signed room mutation', async () => {
    const f = await fixture(), controller = new AbortController();
    let release!: () => void, ready!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const reached = new Promise<void>(resolve => { ready = resolve; });
    const mutate = f.owner.mutate.bind(f.owner);
    vi.spyOn(f.owner, 'mutate').mockImplementation((id, action, options) => mutate(id, async state => {
      const count = state.results.length; const result = await action(state);
      if (state.results.length > count) { ready(); await hold; }
      return result;
    }, options));
    const attempt = f.requester.run(f.id, [f.provider.identity.keyId], 1, controller.signal);
    const rejected = expect(attempt).rejects.toThrow(/cancel/i);
    await reached; controller.abort(new Error('Cancelled during acceptance signing')); release(); await rejected;
    const state = await f.owner.get(f.id);
    expect(state.results).toHaveLength(0); expect(state.poolday ?? []).toHaveLength(0);
    const failure = state.failures.find(record => record.operation === 'peer-forecast')!;
    const manifest = state.pooldayArtifacts!.find(entry => entry.hash === failure.reference)!;
    const retained = JSON.parse(new TextDecoder().decode(await reconstruct(manifest, f.store)));
    expect(retained.executions).toHaveLength(1); expect(retained.messages.length).toBeGreaterThanOrEqual(2);
  });

  it('honors an authenticated cancellation that arrives before its delayed assignment', async () => {
    const f = await fixture(), controller = new AbortController();
    let delayed: string | ArrayBuffer | null = null;
    f.requesterLink.intercept = data => {
      if (typeof data === 'string' && JSON.parse(data).type === PEER_MESSAGE_TYPES.ASSIGNMENT_CLAIM) { delayed = data; return true; }
      return false;
    };
    const attempt = f.requester.run(f.id, [f.provider.identity.keyId], 1, controller.signal);
    const rejected = expect(attempt).rejects.toThrow(/cancel/i);
    await until(() => delayed !== null); controller.abort(new Error('Cancelled before delivery'));
    await until(() => f.worker.metrics.cancelledAssignments === 1);
    f.requesterLink.deliver(delayed!); await rejected;
    await until(() => f.worker.failures.some(reason => reason.includes('cancelled this complete job before admission')));
    expect(f.executions()).toBe(0); expect((await f.owner.get(f.id)).results).toHaveLength(0);
  });

  it('does not dispatch an assignment whose signature finishes after cancellation', async () => {
    const f = await fixture(), controller = new AbortController();
    let release!: () => void, ready!: () => void, signed = false, dispatched = 0;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const reached = new Promise<void>(resolve => { ready = resolve; });
    const sign = crypto.subtle.sign.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'sign').mockImplementation(async (algorithm, key, data) => {
      const assignment = key === f.owner.identity.privateKey && new TextDecoder().decode(data).includes('"type":"assignment_claim"');
      if (assignment) { ready(); await hold; }
      const result = await sign(algorithm, key, data); if (assignment) signed = true; return result;
    });
    f.requesterLink.intercept = data => {
      if (typeof data === 'string' && JSON.parse(data).type === PEER_MESSAGE_TYPES.ASSIGNMENT_CLAIM) dispatched++;
      return false;
    };
    const attempt = f.requester.run(f.id, [f.provider.identity.keyId], 1, controller.signal);
    const rejected = expect(attempt).rejects.toThrow(/cancel/i);
    await reached; controller.abort(new Error('Cancelled during assignment signing')); release();
    await rejected; await until(() => signed);
    expect(dispatched).toBe(0); expect(f.executions()).toBe(0);
  });

  it('rolls back acceptance and its outbox when the evidence transaction fails', async () => {
    const f = await fixture();
    const commit = f.store.commit.bind(f.store);
    vi.spyOn(f.store, 'commit').mockImplementation(async (state, artifacts, options) => {
      if (state.results.length && artifacts?.size) throw new Error('Injected evidence quota failure');
      return commit(state, artifacts, options);
    });
    await expect(f.requester.run(f.id, [f.provider.identity.keyId], 1)).rejects.toThrow(/quota failure/);
    const state = await f.owner.get(f.id);
    expect(state.results).toHaveLength(0); expect(state.poolday ?? []).toHaveLength(0);
    expect(state.outbox.some(record => record.kind === 'result')).toBe(false);
    expect(state.failures.some(record => record.operation === 'peer-forecast' && record.reference)).toBe(true);
  });
});
