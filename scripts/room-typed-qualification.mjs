import { revealRoomAutomation } from './room-browser-fixtures.mjs';
/** Extend the existing real-browser episode through the same shipped controls. */
export async function qualifyTypedStreams(owner, receiver, exported, report) {
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.getByLabel('Refresh selected forecasts when accepted target data changes').uncheck();
  await owner.locator('.room-experiments summary').click();
  const before = await exported(owner, 'typed-before.d4da.json');
  const streamId = before.state.room.payload.target.streamId;
  const ordinary = before.state.results.findLast(result => before.state.runs.some(run =>
    run.recordHash === result.payload.runHash && run.payload.model === 'seasonal-regression' && !run.payload.conditioning));
  if (!ordinary) throw new Error('Missing unchanged baseline comparator');
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.getByLabel('Saved forecast', { exact: true }).selectOption(ordinary.recordHash);
  await owner.getByRole('button', { name: 'Publish as forecast stream', exact: true }).click();
  await owner.getByLabel('Future input', { exact: true }).locator('option').nth(1).waitFor({ state: 'attached' });
  await owner.getByLabel('Scenario variable', { exact: true }).selectOption(streamId);
  await owner.getByLabel('Assumption', { exact: true }).fill('Qualification only: assume the next signal is 100');
  await owner.getByLabel('Next 1 values', { exact: true }).fill('100');
  await owner.getByRole('button', { name: 'Save declared scenario', exact: true }).click();
  const scenario = owner.getByLabel('Future input', { exact: true }).locator('option').filter({ hasText: 'scenario:' });
  await scenario.waitFor({ state: 'attached' });
  await owner.getByLabel('Forecast stream name', { exact: true }).fill('Conditional signal');
  await owner.getByLabel('Input history', { exact: true }).selectOption(streamId);
  await owner.getByLabel('Future input', { exact: true }).selectOption(await scenario.getAttribute('value'));
  await owner.getByRole('button', { name: 'Save forecast subscription', exact: true }).click();
  await owner.getByLabel('Update this forecast stream on this device', { exact: true }).check();
  const control = owner.locator('.room-experiments article').filter({ hasText: 'Conditional signal' });
  await control.getByText('idle', { exact: true }).waitFor();
  const first = await exported(owner, 'typed-first.d4da.json');
  const experiment = first.state.experiments[0];
  const runs = first.state.runs.filter(run => run.payload.subscription?.experimentHash === experiment.recordHash);
  const result = first.state.results.find(result => result.payload.runHash === runs[0]?.recordHash);
  if (runs.length !== 1 || !result || result.payload.output.point[0] === ordinary.payload.output.point[0] || !runs[0].payload.conditioning) {
    throw new Error('The declared future input did not change real conditional execution');
  }
  const kinds = new Set(first.state.versions.map(version => version.payload.descriptor.kind));
  if (kinds.size !== 3 || !first.state.versions.some(version => version.payload.lineage?.resultHash === result.recordHash)) {
    throw new Error('Observed/scenario/forecast lineage was not retained');
  }
  await owner.getByRole('button', { name: '1 · Add streams' }).click();
  await owner.getByRole('button', { name: 'Add or update a stream', exact: true }).click();
  await owner.getByLabel('Destination', { exact: true }).selectOption(streamId);
  await owner.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'qualification-correction.csv', mimeType: 'text/csv',
    buffer: Buffer.from('date,value\n2026-09-02,45\n') });
  await owner.getByText('Stream version saved.', { exact: false }).waitFor();
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await control.getByText('seasonal-regression · 2/32 saved attempts', { exact: true }).waitFor();
  await control.getByText('idle', { exact: true }).waitFor();
  await owner.getByLabel('Update this forecast stream on this device', { exact: true }).uncheck();
  const second = await exported(owner, 'typed-updated.d4da.json');
  const laterRuns = second.state.runs.filter(run => run.payload.subscription?.experimentHash === experiment.recordHash);
  if (laterRuns.length !== 2 || JSON.stringify(laterRuns[0]) !== JSON.stringify(runs[0]) ||
    JSON.stringify(laterRuns[0].payload.subscription.inputHeads) === JSON.stringify(laterRuns[1].payload.subscription.inputHeads)) {
    throw new Error('Subscription correction rewrote history or failed to create distinct frozen inputs');
  }
  await receiver.getByRole('button', { name: '3 · Share / fork' }).click();
  await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
  await receiver.getByText('Room and model bytes accepted.', { exact: false }).waitFor();
  const received = await exported(receiver, 'typed-received.d4da.json');
  for (const field of ['versions', 'runs', 'results', 'experiments']) {
    for (const record of second.state[field]) if (!received.state[field].some(item => JSON.stringify(item) === JSON.stringify(record))) {
      throw new Error('Typed history changed during authorized peer synchronization: ' + field);
    }
  }
  report.workerBeforeTypedReload = await owner.evaluate(() => window.__roomWorkerEvidence);
  await owner.reload();
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.locator('.room-experiments summary').click();
  if (await owner.getByLabel('Update this forecast stream on this device', { exact: true }).isChecked()) throw new Error('Reload silently resumed execution');
  await owner.getByLabel('Update this forecast stream on this device', { exact: true }).check();
  await owner.waitForTimeout(1200); // More than two declared coalescing windows.
  const afterReload = await exported(owner, 'typed-reloaded.d4da.json');
  if (afterReload.state.runs.length !== second.state.runs.length) throw new Error('Restart spent another attempt on unchanged input heads');
  await owner.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await revealRoomAutomation(owner);
  await owner.getByLabel('Update this forecast stream on this device', { exact: true }).uncheck();
  await owner.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    window.__roomTransactionFault = { aborted: false };
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (!window.__roomTransactionFault.aborted && this.name === 'rooms' && this.transaction.db.name === 'd4da-forecast-rooms-v1') {
        window.__roomTransactionFault.aborted = true; this.transaction.abort();
      }
      return request;
    };
  });
  async function writeCorrection() {
    await owner.getByRole('button', { name: '1 · Add streams' }).click();
    await owner.getByRole('button', { name: 'Add or update a stream', exact: true }).click();
    await owner.getByLabel('Destination', { exact: true }).selectOption(streamId);
    await owner.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'transaction-recovery.csv', mimeType: 'text/csv',
      buffer: Buffer.from('date,value\n2026-08-25,17\n') });
  }
  await writeCorrection();
  await owner.getByRole('alert').waitFor();
  const abortReason = await owner.getByRole('alert').innerText();
  if (!await owner.evaluate(() => window.__roomTransactionFault.aborted)) throw new Error('The actual IndexedDB write transaction was not aborted');
  await owner.reload();
  const aborted = await exported(owner, 'typed-aborted-commit.d4da.json');
  if (JSON.stringify(aborted.state.versions) !== JSON.stringify(afterReload.state.versions)) throw new Error('Aborted IndexedDB commit left a partial room version');
  await writeCorrection();
  await owner.getByText('Stream version saved.', { exact: false }).waitFor();
  const committed = await exported(owner, 'typed-recovered-commit.d4da.json');
  if (committed.state.versions.length !== afterReload.state.versions.length + 1) throw new Error('The next ordinary write did not recover after transaction abort');
  report.typed = { experimentHash: experiment.recordHash, initialRun: runs[0].recordHash, nextRun: laterRuns[1].recordHash,
    ordinaryMedian: ordinary.payload.output.point[0], conditionalMedian: result.payload.output.point[0],
    streamKinds: [...kinds], receivedVersions: received.state.versions.length, transactionAbort: { abortReason, recoveredVersions: committed.state.versions.length } };
  report.checks.push('Shipped controls publish a forecast stream, declare a scenario, and execute a numerically different conditional subscription',
    'An observation correction triggers a second immutable subscription result and typed lineage survives real peer synchronization',
    'Reload preserves the attempt budget, requires explicit local restart, and does not recompute unchanged input heads',
    'An injected abort of the real IndexedDB room write leaves no partial version after reload; the next ordinary write succeeds');
}
