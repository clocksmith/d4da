import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sourceEvidence, sha256 } from './room-evidence.mjs';
import { observeRoomWorkers } from './room-worker-evidence.mjs';
const seed = path.resolve(process.argv[2] ?? 'artifacts/forecast-rooms/room-browser-2026-09-05T18-30-07-875Z/room.d4da.json');
const startedAt = new Date().toISOString();
const output = path.resolve('artifacts/forecast-rooms', 'room-peers-' + startedAt.replace(/[:.]/g, '-'));
await fs.mkdir(output, { recursive: true });
const seedBundle = JSON.parse(await fs.readFile(seed, 'utf8'));
const roomId = seedBundle.state.room.payload.id, root = seedBundle.state.room.recordHash;
const inventory = JSON.parse(await fs.readFile('src/rooms/doppler-inventory.json', 'utf8'));
const weight = inventory.files.find(f => f.path.endsWith('model.safetensors'));
const report = { schema: 'd4da.room-peer-qualification/v1', startedAt, status: 'running', checks: [], failures: [],
  topology: 'Three isolated Chrome contexts under one operator on one machine; real WebRTC mesh channels; manually exchanged SDP; STUN configured, no TURN configured',
  dataOrigin: 'disabled for receiver', modelOrigin: 'disabled for all peers after seed import', roomId, root };
report.source = await sourceEvidence(path.resolve('.'));
report.seed = { path: seed, hash: sha256(await fs.readFile(seed)) };
let browser; const pages = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext();
    await context.route('**/qualification-seed.d4da.json', route => route.fulfill({ path: seed, contentType: 'application/json' }));
    await context.route('**/forecast-models/**', route => route.abort());
    await context.route('**/room-data/**', route => route.abort());
    const page = await context.newPage(); page.setDefaultTimeout(120000);
    await observeRoomWorkers(page);
    page.on('pageerror', error => report.failures.push({ peer: i, error: String(error) }));
    await page.goto('http://127.0.0.1:5184/');
    await page.evaluate(async ({ seeded, roomId }) => {
      const { RoomService } = await import('/src/rooms/room.ts');
      const { IndexedRoomStore } = await import('/src/rooms/store.ts');
      const { getSigningIdentity } = await import('/src/lib/signed-record.ts');
      const { createRoomMesh } = await import('/src/rooms/mesh-transport.ts');
      const { RoomPeers } = await import('/src/rooms/peers.ts');
      const service = new RoomService(new IndexedRoomStore(), await getSigningIdentity());
      if (seeded) await service.import(await (await fetch('/qualification-seed.d4da.json')).text());
      const connection = createRoomMesh({ discovery: false });
      const fault = { corruptHash: null, dropHash: null, corrupting: false, dropping: false, injected: [] };
      const original = connection.transport.send;
      connection.transport.send = (peer, data) => {
        if (typeof data === 'string') {
          const control = JSON.parse(data).payload;
          if (control?.kind === 'ready' && control.body.hash === fault.corruptHash) { fault.corrupting = true; fault.corruptHash = null; }
          if (control?.kind === 'ready' && control.body.hash === fault.dropHash) { fault.dropping = true; fault.dropHash = null; }
        } else {
          if (fault.dropping) { fault.dropping = false; fault.injected.push('provider-disappeared'); connection.close(); return false; }
          if (fault.corrupting) {
            fault.corrupting = false; fault.injected.push('corrupt-weight-chunk');
            data = data.slice(0); const bytes = new Uint8Array(data); bytes[bytes.length - 1] ^= 1;
          }
        }
        return original(peer, data);
      };
      const peers = new RoomPeers(service, connection.transport);
      if (seeded) await peers.enable(roomId);
      window.roomQualification = { service, connection, peers, fault };
    }, { seeded: i < 2, roomId });
    pages.push(page); console.log(JSON.stringify({ stage: 'peer-ready', peer: i }));
  }
  const ids = await Promise.all(pages.map(page => page.evaluate(() => window.roomQualification.connection.transport.peerId)));
  const sortedProviders = [0, 1].sort((a, b) => ids[a].localeCompare(ids[b]));
  await pages[sortedProviders[0]].evaluate(hash => { window.roomQualification.fault.corruptHash = hash; }, weight.manifest.chunks[0].hash);
  // The other provider disappears during a later request. The first provider
  // remains useful after its one corrupt contribution is rejected.
  const dropIndex = 5;
  await pages[sortedProviders[1]].evaluate(hash => { window.roomQualification.fault.dropHash = hash; }, weight.manifest.chunks[dropIndex].hash);
  for (let i = 0; i < 2; i++) {
    const offer = await pages[2].evaluate(async id => window.roomQualification.connection.mesh.createDirectOffer(id), ids[i]);
    const answer = await pages[i].evaluate(async ({ id, offer }) => window.roomQualification.connection.mesh.acceptDirectOffer(id, offer), { id: ids[2], offer });
    await pages[2].evaluate(async ({ id, answer }) => window.roomQualification.connection.mesh.acceptDirectAnswer(id, answer), { id: ids[i], answer });
  }
  await pages[2].waitForFunction(() => window.roomQualification.connection.transport.peers().length === 2);
  report.checks.push('Two actual WebRTC mesh connections established'); console.log(JSON.stringify({ stage: 'connected' }));
  await pages[2].evaluate(async ({ roomId, root }) => window.roomQualification.peers.sync(roomId, root), { roomId, root });
  report.checks.push('Origin-disabled complete room and signed model reconstructed from peers');
  const observed = await pages[2].evaluate(() => ({ metrics: window.roomQualification.peers.metrics,
    transfers: window.roomQualification.peers.transfers, failures: window.roomQualification.peers.failures }));
  report.observed = observed;
  if (new Set(observed.transfers.map(r => r.payload.provider)).size < 2) throw new Error('Receiver did not accept useful bytes from two keys');
  if (!observed.metrics.rejectedContributions) throw new Error('No injected corruption rejection');
  report.injections = await Promise.all(pages.slice(0, 2).map(page => page.evaluate(() => window.roomQualification.fault.injected)));
  if (!report.injections.flat().includes('provider-disappeared')) throw new Error('Provider loss was not exercised');
  report.checks.push('Corruption rejected, a provider disappeared, accepted chunks retained and recovery completed');
  const quarantine = await pages[2].evaluate(async roomId => {
    const { service } = window.roomQualification;
    const { toBase64 } = await import('/src/lib/signed-record.ts');
    const state = await service.get(roomId), entries = [];
    for (const record of state.quarantine ?? []) {
      const bytes = await service.store.getBytes(record.observedHash);
      if (record.roomId !== roomId || !record.retained || !bytes) throw new Error('Rejected bytes were not retained in their room');
      entries.push({ record, bytes: toBase64(bytes) });
    }
    if (!entries.length) throw new Error('Missing persisted quarantine evidence');
    return entries;
  }, roomId);
  await fs.writeFile(path.join(output, 'quarantined-chunks.json'), JSON.stringify(quarantine));
  report.quarantine = { records: quarantine.map(entry => entry.record), artifact: 'quarantined-chunks.json' };
  const result = await pages[2].evaluate(async roomId => {
    const { issueForecast } = await import('/src/rooms/forecast.ts');
    const { WorkerForecastExecutor } = await import('/src/rooms/worker-executor.ts');
    const { service } = window.roomQualification;
    const fork = await service.fork(roomId);
    const runner = new WorkerForecastExecutor();
    try { return await issueForecast(service, fork.room.payload.id, runner, 'chronos-bolt-tiny'); }
    finally { runner.close(); }
  }, roomId);
  if (result.payload.backend !== 'doppler-pack/browser-webgpu' || !result.payload.modelReceipt) throw new Error('Recovered model did not execute through Doppler');
  report.result = result; report.checks.push('Forked the recovered room and executed its signed Doppler model without origin access');
  report.browser = browser.version();
  report.workerEvidence = await Promise.all(pages.map(async (page, peer) => ({ peer,
    ...await page.evaluate(() => window.__roomWorkerEvidence) })));
  if (report.failures.length || report.workerEvidence.some(entry => entry.errors.length) ||
    !report.workerEvidence[2].adapters.some(entry => entry.adapter)) throw new Error('Runtime errors or missing adapter evidence');
  if ((await sourceEvidence(path.resolve('.'))).sourceHash !== report.source.sourceHash) throw new Error('Source changed during dev-module qualification');
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error?.stack ?? error); process.exitCode = 1; }
finally {
  await browser?.close(); report.completedAt = new Date().toISOString();
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, checks: report.checks, failure: report.failure }));
}
