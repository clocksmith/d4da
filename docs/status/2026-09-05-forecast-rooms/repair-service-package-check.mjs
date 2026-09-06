import fs from 'node:fs/promises';
import os from 'node:os';
import { connect } from 'node:tls';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes, createHmac } from 'node:crypto';
import { createSigningIdentity, signRecord, canonicalize } from '../../../src/lib/signed-record.ts';
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'd4da-launcher-check-'));
const secret = randomBytes(48).toString('hex');
const processes = [];
async function start(args, options, marker) {
  const child = spawn(process.execPath, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  processes.push(child); let output = '';
  child.stderr.on('data', part => fs.appendFile('artifacts/forecast-rooms/network-packaging-check/child.log', String(part).replaceAll(secret, '[redacted]')));
  child.stdout.on('data', part => fs.appendFile('artifacts/forecast-rooms/network-packaging-check/child.log', String(part).replaceAll(secret, '[redacted]')));
  child.stdout.on('data', part => { output += part; }); child.stderr.on('data', part => { output += part; });
  for (let i = 0; !output.includes(marker) && i < 100 && child.exitCode === null; i++) await new Promise(resolve => setTimeout(resolve, 50));
  if (!output.includes(marker)) throw new Error('Service did not start: ' + output.replaceAll(secret, '[redacted]'));
  return child;
}
try {
  const cert = path.join(temp, 'cert.pem'), key = path.join(temp, 'key.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=turn.example.test', '-addext', 'subjectAltName=DNS:turn.example.test'], { stdio: 'ignore' });
  await fs.chmod(key, 0o600);
  const env = { ...process.env, D4DA_TURN_HOST: 'turn.example.test', D4DA_TURN_SHARED_SECRET: secret, D4DA_TURN_CERT_FILE: cert, D4DA_TURN_KEY_FILE: key,
    D4DA_TURN_PORT: '34881', D4DA_TURN_TLS_PORT: '34443', D4DA_TURN_MIN_PORT: '49400', D4DA_TURN_MAX_PORT: '49409', D4DA_TURN_LISTENING_IP: '127.0.0.1', D4DA_TURN_RELAY_IP: '127.0.0.1' };
  const relay = JSON.parse(execFileSync(process.execPath, ['scripts/run-room-turn.mjs', '--check'], { env, encoding: 'utf8' }));
  if (JSON.stringify(relay).includes(secret) || relay.urls.length !== 3) throw new Error('Bad relay check output');
  let mismatchRejected = false;
  try { execFileSync(process.execPath, ['scripts/run-room-turn.mjs', '--check'], { env: { ...env, D4DA_TURN_HOST: 'wrong.example.test' }, stdio: 'ignore' }); } catch { mismatchRejected = true; }
  if (!mismatchRejected) throw new Error('Wrong certificate accepted');
  const deployEnv = { ...process.env, D4DA_TURN_HOST: 'turn.example.test', D4DA_TURN_URLS: relay.urls.join(','), D4DA_TURN_SECRET_RESOURCE: 'turn-qualification-example', D4DA_TURN_SECRET_VERSION: '1' };
  const deployment = JSON.parse(execFileSync(process.execPath, ['scripts/deploy-room-service.mjs', '--check'], { env: deployEnv, encoding: 'utf8' }));
  if (deployment.published !== false || !deployment.args.includes('--update-env-vars')) throw new Error('Unexpected deployment operation');
  let badPortRejected = false;
  try { execFileSync(process.execPath, ['scripts/deploy-room-service.mjs', '--check'], { env: { ...deployEnv, D4DA_TURN_URLS: 'turn:turn.example.test:99999?transport=udp' }, stdio: 'ignore' }); } catch { badPortRejected = true; }
  if (!badPortRejected) throw new Error('Bad relay port accepted');
  const first = JSON.parse(execFileSync(process.execPath, ['scripts/build-room-service.mjs'], { encoding: 'utf8' }));
  const second = JSON.parse(execFileSync(process.execPath, ['scripts/build-room-service.mjs'], { encoding: 'utf8' }));
  if (first.outputHash !== second.outputHash) throw new Error('Service package differs');
  await start(['--experimental-strip-types', 'server/room-source-server.mjs'], { cwd: first.output, env: { ...env, PORT: '5193' } }, 'd4da-room-source');
  const identity = await createSigningIdentity(), time = Date.now();
  const signed = await signRecord('d4da.room-network-request/v1', { operation: 'rtc', peerId: identity.keyId.slice(7,39) + '00000001', channel: null, signal: null, acknowledgements: [], rejections: [], nonce: crypto.randomUUID(), issuedAt: new Date(time).toISOString(), expiresAt: new Date(time + 30000).toISOString() }, identity);
  const response = await fetch('http://127.0.0.1:5193/api/room-network', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: canonicalize(signed) });
  const text = await response.text(), config = JSON.parse(text), turn = config.rtcConfig?.iceServers[0];
  if (!response.ok || !config.configured || text.includes(secret) || turn.credential !== createHmac('sha1', secret).update(turn.username).digest('base64')) throw new Error('Packaged credential boundary failed, HTTP ' + response.status);
  if ((await fetch('http://127.0.0.1:5193/unknown')).status !== 404) throw new Error('Unexpected service fallback');
  const launcher = await start(['scripts/run-room-turn.mjs'], { env }, 'tlsCertificateFingerprint');
  const ca = await fs.readFile(cert);
  let tlsProtocol = null;
  for (let i = 0; i < 20; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    try {
      tlsProtocol = await new Promise((resolve, reject) => {
        const socket = connect({ host: '127.0.0.1', port: 34443, servername: 'turn.example.test', ca, rejectUnauthorized: true, minVersion: 'TLSv1.2' });
        socket.setTimeout(2000, () => socket.destroy(new Error('TLS timeout')));
        socket.once('error', reject);
        socket.once('secureConnect', () => { const protocol = socket.getProtocol(); socket.destroy(); resolve(protocol); });
      });
      break;
    } catch { /* Listener may not be ready yet. */ }
  }
  if (!tlsProtocol) throw new Error('TURN TLS handshake failed');
  console.log(JSON.stringify({ passed: true, recordedAt: new Date().toISOString(), node: process.version, package: first,
    checks: ['Repeated service packaging is byte-identical', 'Packaged service starts without node_modules', 'Actual canonical signed request returns a valid expiring Reploid TURN credential', 'Unknown route rejects', 'Current matching TLS certificate accepted; wrong hostname rejected', 'Actual coturn starts from the production launcher and completes a verified TLS handshake with a locally trusted certificate', 'Deployment dry-run preserves other environment variables and injects a versioned secret reference', 'Invalid TURN port rejected'],
    tlsProtocol, deploymentPublished: false, relayBrowserTlsQualified: false, publicCertificateTrustQualified: false, secretRetained: false }, null, 2));
} finally {
  for (const process of processes.reverse()) if (process.exitCode === null) { process.kill('SIGTERM'); await new Promise(resolve => process.once('exit', resolve)); }
  await fs.rm(temp, { recursive: true, force: true });
}
