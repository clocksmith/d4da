import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startRun, finishRun } from './run-evidence.mjs';
import { sha256 } from './room-evidence.mjs';

const origin = process.env.D4DA_QUALIFICATION_ORIGIN ?? 'http://127.0.0.1:5185/';
const run = await startRun(process.cwd(), 'forecast-rooms', process.argv, { origin,
  oracle: 'Exact values survive actual owner changes; concurrent clients retain distinct writes and statistics',
  topology: 'One Chrome browser context on one machine; no independent operator claim' });
const evidence = { status: 'running', checks: [], errors: [], responses: [] };
let browser;
try {
  const response = await fetch(new URL('room-build.json', origin));
  if (!response.ok) throw new Error('A recorded build is required');
  const buildBytes = Buffer.from(await response.arrayBuffer());
  evidence.build = JSON.parse(buildBytes.toString());
  await fs.writeFile(path.join(run.directory, 'room-build.json'), buildBytes);
  const names = (await fs.readdir('dist/assets')).filter(file => /^db-[^.]+\.js$/.test(file));
  if (names.length !== 1) throw new Error('Expected one DatabaseService module');
  const moduleUrl = new URL('assets/' + names[0], origin).href;
  const moduleBytes = Buffer.from(await (await fetch(moduleUrl)).arrayBuffer());
  evidence.module = { url: moduleUrl, hash: sha256(moduleBytes), sizeBytes: moduleBytes.length };
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  evidence.browser = browser.version();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    window.__storageWorkers = [];
    globalThis.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.__storageWorkers.push({ worker: this, url: String(args[0]) });
        this.addEventListener('error', event => console.error('Database worker startup:', event.message, event.filename, event.lineno, event.error?.stack));
      }
    };
  });

  page.on('pageerror', error => evidence.errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') evidence.errors.push(message.text()); });
  await page.route('**/__storage-qualification', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><title>Persistent database qualification</title>' }));
  await page.goto(new URL('__storage-qualification', origin).href);
  const observed = await page.evaluate(async moduleUrl => {
    const module = await import(moduleUrl);
    const classes = Object.values(module).filter(value => typeof value === 'function' && value.prototype?.insertPoints && value.prototype?.ownerInfo);
    if (classes.length !== 1) throw new Error('DatabaseService boundary is ambiguous');
    const [DatabaseService] = classes;
    const a = new DatabaseService(), b = new DatabaseService();
    await Promise.all([a.init(), b.init()]);
    const original = await a.ownerInfo(), concurrent = await b.ownerInfo();
    if (original.instance === concurrent.instance || original.storage !== concurrent.storage) throw new Error('Expected independent workers coordinated on the same database path');
    await Promise.all([a.insertPoints([{ eventTime: 1, ingestTime: 1, value: 42 }], 'storage-proof'),
      b.insertPoints([{ eventTime: 2, ingestTime: 2, value: 43 }], 'storage-proof')]);
    const stats = { timestamp: 10, peers: { total: 1, active: 1, connected: 1 }, dht: { routingSize: 0, contentHashes: 0, providers: 0 },
      mesh: { direct: 0, known: 0, relayed: 0 }, transfer: { requests: 0, success: 0, failed: 0, bytes: 0 }, storage: { items: 0, bytes: 0 }, receipts: { total: 0, settled: 0 } };
    await Promise.all([a.insertNetworkStats(stats), b.insertNetworkStats({ ...stats, peers: { total: 2, active: 2, connected: 2 } })]);
    const history = await a.queryNetworkStats(10, 10);
    if (history.length !== 2 || new Set(history.map(row => row.producerId)).size !== 2) throw new Error('Concurrent statistics overwrite producer history');
    const values = [...(await b.querySeries('storage-proof')).values];
    if (JSON.stringify(values) !== '[42,43]') throw new Error('Concurrent data writes differ from oracle');
    await b.close(); await a.close();
    const reopened = new DatabaseService(); await reopened.init();
    const next = await reopened.ownerInfo();
    if (next.instance === original.instance) throw new Error('Old owner survived supposed termination');
    const recovered = [...(await reopened.querySeries('storage-proof')).values];
    if (JSON.stringify(recovered) !== '[42,43]') throw new Error('OPFS values did not survive actual owner restart');
    await reopened.insertPoints([{ eventTime: 3, ingestTime: 3, value: 44 }], 'storage-proof');
    // Retain a live owner for the separate abrupt-termination check.
    window.__storageQualification = { DatabaseService, owner: reopened, next };
    return { original, concurrent, next, values, recovered, history };
  }, moduleUrl);
  evidence.observed = observed;
  evidence.checks.push('Independent workers serialize file ownership, keep both data writes and separate producer statistics',
    'Last-client close releases the owner; a new instance recovers the exact OPFS values');
  evidence.abruptTarget = await page.evaluate(() => {
    const target = window.__storageWorkers.filter(worker => /db.worker/.test(worker.url)).at(-1);
    if (!target) throw new Error('Could not identify the live database worker');
    target.worker.terminate(); return { url: target.url, method: 'native Worker.terminate' };
  });
  evidence.abrupt = await page.evaluate(async () => {
    const { DatabaseService, next } = window.__storageQualification;
    const db = new DatabaseService(); await db.init();
    const owner = await db.ownerInfo();
    const values = [...(await db.querySeries('storage-proof')).values];
    if (owner.instance === next.instance || JSON.stringify(values) !== '[42,43,44]') throw new Error('Acknowledged data did not survive abrupt owner termination');
    await db.close(); return { owner, values };
  });
  evidence.checks.push('Abrupt owner termination after an acknowledged write preserves the exact new value');
  evidence.temporalJoin = await page.evaluate(async () => {
    const { DatabaseService } = window.__storageQualification;
    const db = new DatabaseService(); await db.init();
    try {
      await db.insertPoints([
        { eventTime: 10, ingestTime: 1, value: 10, sourceReleaseTime: 1 },
        { eventTime: 10, ingestTime: 3, value: 30, sourceReleaseTime: 2 },
        { eventTime: 10, ingestTime: 4, value: 0, retracted: true, sourceReleaseTime: 4 },
        { eventTime: 20, ingestTime: 1, value: 20, sourceReleaseTime: 1 },
        { eventTime: 20, ingestTime: 5, value: 25, sourceReleaseTime: 0 },
        { eventTime: 30, ingestTime: 1, value: 30 },
      ], 'join-left');
      await db.insertPoints([
        { eventTime: 5, ingestTime: 1, value: 5, sourceReleaseTime: 1 },
        { eventTime: 15, ingestTime: 1, value: 15, sourceReleaseTime: 1 },
        { eventTime: 15, ingestTime: 4, value: 0, retracted: true, sourceReleaseTime: 4 },
      ], 'join-right');
      await db.executeQuery('INSERT INTO points (series_id,t_event,t_ingest,value,source_release) VALUES (?, ?, ?, ?, ?)', ['join-right', 25, 1, null, 1]);
      const fixtures = [
        { options: { knowledgeCutoff: 2 }, expected: [[10,20,30], [10,20,30], [5,15,'missing']] },
        { options: { knowledgeCutoff: 3 }, expected: [[10,20,30], [30,20,30], [5,15,'missing']] },
        { options: { knowledgeCutoff: 5 }, expected: [[20,30], [25,30], [5,'missing']] },
        { options: { cutoffMode: 'source-vintage', knowledgeCutoff: 1 }, expected: [[10,20], [10,20], [5,15]] },
        { options: { knowledgeCutoff: 3, start: 20, end: 30, limit: 1 }, expected: [[20], [20], [15]] },
        { options: { knowledgeCutoff: 3, start: 40 }, expected: [[], [], []] },
        { options: { knowledgeCutoff: 3, limit: 0 }, expected: [[], [], []] },
      ];
      const cases = [];
      for (const fixture of fixtures) {
        const result = await db.runAsofJoin('join-left', 'join-right', fixture.options);
        const actual = [result.timestamps, result.leftVals, result.rightVals].map(values => [...values].map(value => Number.isNaN(value) ? 'missing' : value));
        if (JSON.stringify(actual) !== JSON.stringify(fixture.expected)) throw new Error('ASOF revision/cutoff oracle differs: ' + JSON.stringify({ ...fixture, actual }));
        cases.push({ ...fixture, actual, timing: result.timing });
      }
      return cases;
    } finally { await db.close(); }
  });
  evidence.checks.push('Real DuckDB ASOF joins preserve corrections, retractions, nullable values, and distinct acquisition/source-vintage ordering');
  if (evidence.errors.length) throw new Error('Browser errors occurred during storage qualification');
  evidence.status = 'passed';
} catch (error) { evidence.status = 'failed'; evidence.failure = String(error.stack ?? error); process.exitCode = 1; }
finally {
  await browser?.close(); await finishRun(run, evidence);
  console.log(JSON.stringify({ directory: run.directory, status: evidence.status, checks: evidence.checks, failure: evidence.failure }));
}
