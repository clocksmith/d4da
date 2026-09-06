import fs from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { canonicalize, createSigningIdentity, signRecord } from '../src/lib/signed-record.ts';
import { NETWORK_REQUEST_SCHEMA } from '../src/network/room-network-protocol.ts';
import { startRun, finishRun } from './run-evidence.mjs';
import { sha256 } from './room-evidence.mjs';

const origin = new URL(process.argv.find(arg => arg.startsWith('--origin='))?.slice(9) ?? 'https://data.d4da.com');
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
  throw new Error('Expected a public HTTPS origin');
}
const run = await startRun(process.cwd(), 'forecast-rooms', process.argv, { origin: origin.origin, topology: 'One operator, real public HTTP service' });
const report = { status: 'running', cases: [] };
try {
  const identity = await createSigningIdentity();
  const peerId = identity.keyId.slice(7, 39) + randomBytes(4).toString('hex');
  const signed = async (now = Date.now()) => canonicalize(await signRecord(NETWORK_REQUEST_SCHEMA, {
    peerId, nonce: randomUUID(), issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 30000).toISOString(),
    operation: 'rtc', channel: null, signal: null, acknowledgements: [], rejections: [],
  }, identity));
  async function request(name, pathname, status, body) {
    const start = performance.now();
    const response = await fetch(new URL(pathname, origin), { method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : { body, headers: { 'Content-Type': 'application/json' } }), signal: AbortSignal.timeout(30000) });
    const reader = response.body.getReader(), parts = []; let size = 0;
    try {
      for (;;) { const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > 262144) throw new Error('Public source response exceeded 256 KiB'); parts.push(value); }
    } finally { await reader.cancel(); }
    const bytes = Buffer.concat(parts), contentType = response.headers.get('content-type');
    const result = { name, status: response.status, expectedStatus: status, elapsedMs: performance.now() - start,
      contentType, sizeBytes: size, responseHash: sha256(bytes) };
    report.cases.push(result);
    if (response.status !== status || !contentType?.includes('application/json')) throw new Error(name + ' returned the wrong public protocol');
    return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  }
  await request('unsigned GET rejected', '/api/room-network', 405);
  await request('unsigned POST rejected', '/api/room-network', 400, '{}');
  await request('expired signed request rejected', '/api/room-network', 400, await signed(Date.now() - 60000));
  const body = await signed();
  const rtc = await request('signed RTC credentials issued', '/api/room-network', 200, body);
  if (!rtc.configured || Date.parse(rtc.expiresAt) <= Date.now() || !rtc.rtcConfig?.iceServers?.length ||
      rtc.rtcConfig.iceServers.some(server => !server.username || !server.credential)) throw new Error('Missing actual expiring relay credentials');
  report.rtc = { configured: rtc.configured, expiresAt: rtc.expiresAt, urls: rtc.rtcConfig.iceServers.flatMap(server => server.urls) };
  await request('signed request replay rejected', '/api/room-network', 400, body);
  const tampered = JSON.parse(await signed()); tampered.payload.nonce = randomUUID();
  await request('tampered signed request rejected', '/api/room-network', 400, canonicalize(tampered));
  const source = await request('fixed EIA source', '/api/room-sources/eia-storage', 200);
  if (source.release_name !== 'Weekly Natural Gas Storage Report' || !source.release_date || !source.current_week) throw new Error('Unexpected EIA source identity');
  report.source = { releaseName: source.release_name, releaseDate: source.release_date, currentWeek: source.current_week };
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); process.exitCode = 1; }
await fs.writeFile(run.directory + '/service.json', JSON.stringify(report, null, 2) + '\n');
await finishRun(run, report);
console.log(JSON.stringify({ directory: run.directory, ...report }));
