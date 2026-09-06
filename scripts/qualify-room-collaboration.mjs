import { revealRoomConnectionOptions, revealRoomAutomation } from './room-browser-fixtures.mjs';
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { installJobFaults } from './room-job-faults.mjs';
import { observeRoomWorkers } from './room-worker-evidence.mjs';
import { qualifyTypedStreams } from './room-typed-qualification.mjs';
const startedAt = new Date().toISOString();
const output = path.resolve('artifacts/forecast-rooms', 'room-collaboration-' + startedAt.replace(/[:.]/g, '-'));
await fs.mkdir(output, { recursive: true });
const origin = process.env.D4DA_QUALIFICATION_ORIGIN ?? 'http://127.0.0.1:5185/';
const report = { schema: 'd4da.room-collaboration-qualification/v1', startedAt, status: 'running', checks: [], failures: [],
  topology: 'Three isolated Chrome contexts on one machine, one operator, actual WebRTC channels, manual SDP exchange through the shipped UI',
  input: 'Synthetic daily signal; this test establishes application composition, not financial forecasting skill or independent adoption' };
const csv = 'date,value\n' + Array.from({ length: 14 }, (_, i) =>
  new Date(Date.UTC(2026, 7, 20 + i)).toISOString().slice(0, 10) + ',' + (20 + i)).join('\n');
let browser; const pages = [];
async function exported(page, filename) {
  await page.getByRole('button', { name: '3 · Share / fork' }).click();
  const download = page.waitForEvent('download', { timeout: 120000 });
  await page.getByRole('button', { name: 'Export complete room', exact: true }).click();
  await (await download).saveAs(path.join(output, filename));
  return JSON.parse(await fs.readFile(path.join(output, filename), 'utf8'));
}
async function connect(source, receiver) {
  await source.getByRole('button', { name: '3 · Share / fork' }).click();
  await receiver.getByRole('button', { name: '3 · Share / fork' }).click().catch(() => {});
  await source.getByRole('button', { name: 'Seed room / create invitation', exact: true }).click();
  await source.getByText('Serving permitted room bytes.', { exact: false }).waitFor();
  await receiver.getByLabel('Invitation or connection message', { exact: true }).fill(await source.locator('textarea[readonly]').inputValue());
  await receiver.getByRole('button', { name: 'Accept connection message', exact: true }).click();
  const status = receiver.getByText(/Send the connection reply to the room host\.|Peer is already connected\./);
  await status.waitFor();
  if ((await status.innerText()).includes('already connected')) return;
  await source.getByLabel('Invitation or connection message', { exact: true }).fill(await receiver.locator('textarea[readonly]').inputValue());
  await source.getByRole('button', { name: 'Accept connection message', exact: true }).click();
  await source.getByText('Send this answer back.', { exact: false }).waitFor();
  await receiver.getByLabel('Invitation or connection message', { exact: true }).fill(await source.locator('textarea[readonly]').inputValue());
  await receiver.getByRole('button', { name: 'Accept connection message', exact: true }).click();
  await receiver.getByText('Connection accepted.', { exact: false }).waitFor();
}
try {
  const buildResponse = await fetch(new URL('room-build.json', origin));
  if (!buildResponse.ok) throw new Error('Qualification requires a recorded application build; run npm run build and preview it');
  const buildBytes = Buffer.from(await buildResponse.arrayBuffer());
  const build = JSON.parse(buildBytes.toString('utf8'));
  if (build.schema !== 'd4da.room-build/v1') throw new Error('Unknown build evidence');
  await fs.writeFile(path.join(output, 'room-build.json'), buildBytes);
  report.build = { sourceHash: build.source.sourceHash, outputHash: build.outputHash, receiptHash: createHash('sha256').update(buildBytes).digest('hex') };
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage(); page.setDefaultTimeout(120000);
    await observeRoomWorkers(page);
    page.on('pageerror', error => report.failures.push({ peer: i, error: String(error) }));
    await page.goto(origin); await page.locator('#room-join').waitFor(); await revealRoomConnectionOptions(page); pages.push(page);
  }
  const [owner, seed, receiver] = pages;
  await owner.getByRole('button', { name: 'Add a CSV stream', exact: true }).click();
  await owner.getByLabel('Units', { exact: true }).fill('count');
  await owner.getByLabel('License or permission reference').fill('urn:d4da:qualification:synthetic-permitted');
  await owner.getByLabel('I may redistribute these data').check();
  await owner.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'qualification-signal.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await owner.getByRole('heading', { name: 'qualification-signal', exact: true }).waitFor();
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
  await owner.getByText('Forecasts saved.', { exact: true }).waitFor();
  if (await owner.locator('tbody tr').count() !== 4) throw new Error('Initial four-model comparison did not complete');
  await owner.getByRole('button', { name: '3 · Share / fork' }).click();
  await owner.getByRole('button', { name: 'Permit public sharing', exact: true }).click();
  await owner.getByText('Public sharing permission saved.', { exact: true }).waitFor();
  const before = await exported(owner, 'seed.d4da.json');
  report.checks.push('Shipped UI creates a permitted synthetic room and runs four models, including the real signed Doppler Pack');
  console.log(JSON.stringify({ stage: 'initial-comparison-and-export', output }));
  await seed.locator('input[type=file][accept=".json,application/json"]').setInputFiles(path.join(output, 'seed.d4da.json'));
  await seed.getByRole('heading', { name: 'qualification-signal', exact: true }).waitFor();
  for (const page of pages) {
    await page.context().route('**/forecast-models/**', route => route.abort());
    await page.context().route('**/room-data/**', route => route.abort());
  }
  for (const source of [owner, seed]) {
    await source.getByRole('button', { name: '3 · Share / fork' }).click();
    await source.getByRole('button', { name: 'Seed room / create invitation', exact: true }).click();
    await source.getByText('Serving permitted room bytes.', { exact: false }).waitFor();
    const invitation = await source.locator('textarea[readonly]').inputValue();
    await receiver.getByLabel('Invitation or connection message', { exact: true }).fill(invitation);
    await receiver.getByRole('button', { name: 'Accept connection message', exact: true }).click();
    await receiver.getByText('Send the connection reply to the room host.', { exact: false }).waitFor();
    const offer = await receiver.locator('textarea[readonly]').inputValue();
    await source.getByLabel('Invitation or connection message', { exact: true }).fill(offer);
    await source.getByRole('button', { name: 'Accept connection message', exact: true }).click();
    await source.getByText('Send this answer back.', { exact: false }).waitFor();
    const answer = await source.locator('textarea[readonly]').inputValue();
    await receiver.getByLabel('Invitation or connection message', { exact: true }).fill(answer);
    await receiver.getByRole('button', { name: 'Accept connection message', exact: true }).click();
    await receiver.getByText('Connection accepted.', { exact: false }).waitFor();
  }
  await receiver.getByText('2 connected peers.', { exact: false }).waitFor();
  await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
  await receiver.getByRole('heading', { name: 'qualification-signal', exact: true }).waitFor();
  const recovered = await exported(receiver, 'recovered.d4da.json');
  if (new Set(recovered.state.transfers.map(receipt => receipt.payload.provider)).size < 2) throw new Error('Useful bytes did not come from two provider keys');
  if (recovered.state.room.recordHash !== before.state.room.recordHash) throw new Error('Room root changed during recovery');
  report.checks.push('Origin-disabled recovery uses the invitation UI, two actual peer connections, and durable receipts from both provider keys');
  await receiver.getByText('Transfer records and connection options', { exact: true }).click();
  await receiver.getByRole('button', { name: 'Measure connections', exact: true }).click();
  await receiver.locator('.room-connection-stats').waitFor();
  report.connectionMeasurement = await receiver.locator('.room-connection-stats').innerText();
  if (/unknown protocol|unknown to/.test(report.connectionMeasurement)) throw new Error('Actual selected connection evidence is missing');
  report.checks.push('The shipped connection inspector records selected ICE candidate types and transport byte counters without exporting IP addresses');
  console.log(JSON.stringify({ stage: 'two-peer-recovery', output }));
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.getByLabel('Include Chronos-Bolt', { exact: false }).uncheck();
  await owner.getByLabel('Refresh selected forecasts when accepted target data changes').check();
  await owner.getByRole('button', { name: '1 · Add streams' }).click();
  await owner.getByRole('button', { name: 'Add or update a stream', exact: true }).click();
  const streamId = before.state.room.payload.target.streamId;
  await owner.getByLabel('Destination', { exact: true }).selectOption(streamId);
  await owner.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'qualification-outcome.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,value\n2026-09-03,34\n') });
  await owner.getByText('Stream version saved.', { exact: false }).waitFor();
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.getByText('Automatic forecasts: idle · 1/32', { exact: false }).waitFor();
  await owner.locator('.room-review summary').click();
  await owner.getByLabel('Forecast', { exact: true }).selectOption(before.state.results[0].recordHash);
  await owner.getByLabel('Observed outcome', { exact: true }).selectOption({ index: 1 });
  await owner.getByLabel("I checked that this outcome edition satisfies the room's first-published rule").check();
  await owner.getByLabel('Reason and evidence reference').fill('Known first synthetic outcome in qualify-room-collaboration.mjs; retrospective composition check only.');
  await owner.getByRole('button', { name: 'Save review', exact: true }).click();
  await owner.getByText('Review outcomes · 1 currently admitted', { exact: true }).waitFor();
  await receiver.getByRole('button', { name: '3 · Share / fork' }).click();
  await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
  await receiver.getByText('Room and model bytes accepted.', { exact: false }).waitFor();
  const updated = await exported(receiver, 'updated.d4da.json');
  if (updated.state.versions.length !== 2 || updated.state.results.length !== 7 || updated.state.reviews.length !== 1) throw new Error('Updated history, forecasts or admitted review did not converge');
  if (JSON.stringify(updated.state.runs[0]) !== JSON.stringify(before.state.runs[0])) throw new Error('A source update mutated the earlier run');
  report.checks.push('A later source observation triggers a new comparison while the original run remains byte-equivalent',
    'An explicit retrospective outcome review is retained and synchronized to the other participant');
  await receiver.screenshot({ path: path.join(output, 'recovered-room.png'), fullPage: true });
  report.records = { roomRoot: updated.state.room.recordHash, versions: updated.state.versions.length, runs: updated.state.runs.length,
    results: updated.state.results.length, reviews: updated.state.reviews.length, transfers: updated.state.transfers.length,
    seedHash: createHash('sha256').update(await fs.readFile(path.join(output, 'seed.d4da.json'))).digest('hex') };
  if (process.argv.includes('--jobs')) {
    await connect(owner, seed);
    for (const provider of [seed, receiver]) {
      await provider.getByRole('button', { name: 'Contribute complete forecasts', exact: true }).click();
      await provider.getByText('Offering one complete job at a time', { exact: false }).waitFor();
    }
    await owner.getByRole('button', { name: 'Find forecast providers', exact: true }).click();
    const options = owner.getByRole('checkbox', { name: /^Use forecast provider/ });
    await options.nth(1).waitFor();
    for (const option of await options.all()) await option.check();
    await owner.getByRole('button', { name: 'Authorize selected providers and forecast', exact: true }).click();
    await owner.getByText('Accepted complete forecast from 2 provider keys.', { exact: false }).waitFor();
    await owner.getByRole('button', { name: 'Reproduce peer forecast locally', exact: true }).click();
    await owner.getByText('Local reproduction accepted on the same frozen input.', { exact: false }).waitFor();
    const remote = await exported(owner, 'remote-accepted.d4da.json');
    const episode = remote.state.poolday?.[0];
    if (!episode || new Set(episode.executions.map(e => e.assignment.providerId)).size !== 2 ||
      episode.executions.some(e => e.receipt.forecast.executionReceipt.operation !== 'forecast' ||
        e.receipt.forecast.executionReceipt.assignmentHash !== e.request.assignmentHash)) throw new Error('Actual complete Doppler peer evidence is missing');
    await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
    await receiver.getByText('Room and model bytes accepted.', { exact: false }).waitFor();
    const acceptedCopy = await exported(receiver, 'remote-recovered.d4da.json');
    if (acceptedCopy.state.poolday?.[0]?.acceptance.requesterSignature !== episode.acceptance.requesterSignature) throw new Error('Original requester acceptance changed during peer recovery');
    report.checks.push('Two opted-in peers execute the complete signed Doppler Pack for one frozen request; all quantiles agree and the requester accepts',
      'The original Poolday assignment, receipt, comparison and acceptance records survive peer synchronization and portable export');
    report.remote = { accepted: remote.state.results.filter(r => r.payload.execution === 'peer').map(r => r.payload),
      agreement: episode.agreement, evidence: 'Application worker execution; actual returned adapter information is retained in workerEvidence. Three contexts, one machine/operator.' };
    report.localControl = remote.state.results.filter(r => r.payload.comparison !== null).map(r => r.payload);
    report.checks.push('A fresh local worker reproduces the identical frozen peer run; local and shared costs are retained without asserting a sharing advantage');
    await owner.screenshot({ path: path.join(output, 'remote-accepted.png'), fullPage: true });
    if (process.argv.includes('--adverse')) {
      await installJobFaults(seed);
      const adverse = [];
      for (const mode of ['tampered-receipt', 'signed-disagreement', 'drop-result']) {
        await seed.evaluate(mode => { window.__roomJobFault.mode = mode; }, mode);
        await owner.getByRole('button', { name: 'Find forecast providers', exact: true }).click();
        await owner.getByRole('button', { name: 'Authorize selected providers and forecast', exact: true }).click();
        if (mode === 'drop-result') {
          await seed.waitForFunction(() => window.__roomJobFault.count >= 3);
          await owner.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
        await owner.getByRole('alert').waitFor();
        const reason = await owner.getByRole('alert').innerText();
        const state = await exported(owner, mode + '.d4da.json');
        if (mode === 'tampered-receipt' && !reason.includes('receipt rejected')) throw new Error('Receipt corruption failed at an unexpected boundary: ' + reason);
        if (mode === 'signed-disagreement' && !reason.includes('values disagree')) throw new Error('Signed disagreement did not reach the comparison oracle: ' + reason);
        if (state.state.poolday.length !== 1 || state.state.results.filter(r => r.payload.execution === 'peer').length !== 1) throw new Error('Rejected peer work became accepted state');
        if (!state.state.failures.some(f => f.operation === 'peer-forecast' && f.reference && state.state.pooldayArtifacts.some(a => a.hash === f.reference))) throw new Error('Rejected original job records were not retained');
        adverse.push({ mode, reason, runs: state.state.runs.length, acceptedPeerResults: 1, failures: state.state.failures.length });
      }
      const injection = await seed.evaluate(() => ({ count: window.__roomJobFault.count, errors: window.__roomJobFault.errors }));
      if (injection.count !== 3 || injection.errors.length) throw new Error('Adverse injection did not complete: ' + JSON.stringify(injection));
      report.adverse = { cases: adverse, injection };
      report.checks.push('The unchanged application rejects a valid outer message with a damaged receipt, rejects a fully signed disagreeing result, and cancels a missing result without admitting any of those attempts');
      await seed.evaluate(() => { window.__roomJobFault.mode = 'drop-provider'; });
      await owner.getByRole('button', { name: 'Find forecast providers', exact: true }).click();
      const lossStarted = performance.now();
      await owner.getByRole('button', { name: 'Authorize selected providers and forecast', exact: true }).click();
      await seed.waitForFunction(() => window.__roomJobFault.disconnectedAssignments.length === 1);
      await owner.getByRole('alert').waitFor({ timeout: 30000 });
      const reason = await owner.getByRole('alert').innerText();
      if (!reason.includes('provider disconnected')) throw new Error('Provider loss did not reach the bounded disconnection boundary: ' + reason);
      const lost = await exported(owner, 'provider-disconnected.d4da.json');
      if (lost.state.poolday.length !== 1 || lost.state.results.filter(result => result.payload.execution === 'peer').length !== 1) throw new Error('Incomplete provider-loss work became accepted state');
      report.adverse.providerLoss = { reason, durationMs: performance.now() - lossStarted,
        assignments: await seed.evaluate(() => window.__roomJobFault.disconnectedAssignments), acceptedPeerResults: 1 };
      report.checks.push('A provider loses its actual data channels after submitting a complete Doppler job to its worker; the requester records bounded failure without accepting partial work');
    }
  }
  if (process.argv.includes('--typed')) await qualifyTypedStreams(owner, receiver, exported, report);
  report.browser = await browser.version();
  report.workerEvidence = await Promise.all(pages.map(async (page, peer) => ({ peer,
    ...await page.evaluate(() => window.__roomWorkerEvidence) })));
  if (report.workerBeforeTypedReload) {
    report.workerAfterTypedReload = report.workerEvidence[0];
    report.workerEvidence[0] = { peer: 0, document: 'before the explicit persistence reload', ...report.workerBeforeTypedReload };
  }
  if (report.failures.length || report.workerEvidence.some(entry => entry.errors.length)) throw new Error('Unexpected page or worker error during qualification');
  const expectedPeers = process.argv.includes('--jobs') ? report.workerEvidence : report.workerEvidence.slice(0, 1);
  if (expectedPeers.some(entry => !entry.adapters.length || entry.adapters.some(e => !e.adapter))) throw new Error('Execution adapter evidence is missing');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error?.stack ?? error); process.exitCode = 1;
  for (const [index, page] of pages.entries()) {
    await fs.writeFile(path.join(output, `peer-${index}.txt`), await page.locator('body').innerText().catch(() => 'Unavailable'));
    await page.screenshot({ path: path.join(output, `peer-${index}.png`), fullPage: true }).catch(() => {});
  }
} finally {
  report.workerEvidence ??= await Promise.all(pages.map(async (page, peer) => ({ peer,
    ...await page.evaluate(() => window.__roomWorkerEvidence).catch(() => ({ unavailable: true })) })));
  await browser?.close(); report.completedAt = new Date().toISOString();
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, checks: report.checks, failure: report.failure }));
}
