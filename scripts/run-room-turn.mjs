import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import { isIP } from 'node:net';
import { spawn } from 'node:child_process';

const env = process.env;
const required = name => {
  const value = env[name];
  if (!value || /[\r\n\0#]/.test(value)) throw new Error('Missing or invalid ' + name);
  return value;
};
const host = required('D4DA_TURN_HOST');
if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('D4DA_TURN_HOST must be a hostname without a port');
const secret = required('D4DA_TURN_SHARED_SECRET');
if (secret.length < 32 || secret.length > 256) throw new Error('TURN shared secret must contain 32–256 characters');
const certificateFile = path.resolve(required('D4DA_TURN_CERT_FILE')), keyFile = path.resolve(required('D4DA_TURN_KEY_FILE'));
const certificate = new X509Certificate(await fs.readFile(certificateFile));
const key = createPrivateKey(await fs.readFile(keyFile));
if (!certificate.checkHost(host) || Date.parse(certificate.validTo) <= Date.now() || Date.parse(certificate.validFrom) > Date.now() ||
    !certificate.publicKey.export({ type: 'spki', format: 'der' }).equals(createPublicKey(key).export({ type: 'spki', format: 'der' }))) {
  throw new Error('TURN certificate must cover the hostname, be current and match its private key');
}
const positive = (name, fallback, maximum) => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error('Invalid ' + name);
  return value;
};
const listeningPort = positive('D4DA_TURN_PORT', 3478, 65535), tlsPort = positive('D4DA_TURN_TLS_PORT', 443, 65535);
const minimum = positive('D4DA_TURN_MIN_PORT', 49160, 65535), maximum = positive('D4DA_TURN_MAX_PORT', 49359, 65535);
if (minimum > maximum || maximum - minimum > 4096 || listeningPort === tlsPort) throw new Error('Invalid TURN port bounds');
const quotas = {
  allocationsPerUsername: positive('D4DA_TURN_USER_QUOTA', 8, 32),
  totalAllocations: positive('D4DA_TURN_TOTAL_QUOTA', 128, 1024),
  // Coturn reserves the per-session allowance at allocation, even while idle.
  // Leave room for multiple interfaces/transports, reconnect overlap and leases
  // left by abruptly closed peers without increasing the aggregate ceiling.
  sessionBytesPerSecond: positive('D4DA_TURN_SESSION_BYTES_PER_SECOND', 1000000, 100000000),
  totalBytesPerSecond: positive('D4DA_TURN_TOTAL_BYTES_PER_SECOND', 50000000, 1000000000),
};
if (quotas.sessionBytesPerSecond > quotas.totalBytesPerSecond) throw new Error('Session bandwidth exceeds total relay capacity');
const lines = [`realm=${host}`, 'use-auth-secret', 'static-auth-secret=' + secret, 'fingerprint',
  `listening-port=${listeningPort}`, `tls-listening-port=${tlsPort}`, `min-port=${minimum}`, `max-port=${maximum}`,
  'cert=' + certificateFile, 'pkey=' + keyFile, 'no-tlsv1', 'no-tlsv1_1', 'no-dtls', 'no-cli',
  'no-multicast-peers', 'no-tcp-relay', 'stale-nonce=600', 'max-allocate-lifetime=600',
  'user-quota=' + quotas.allocationsPerUsername, 'total-quota=' + quotas.totalAllocations,
  'max-bps=' + quotas.sessionBytesPerSecond, 'bps-capacity=' + quotas.totalBytesPerSecond,
  'denied-peer-ip=0.0.0.0-0.255.255.255', 'denied-peer-ip=10.0.0.0-10.255.255.255',
  'denied-peer-ip=127.0.0.0-127.255.255.255', 'denied-peer-ip=169.254.0.0-169.254.255.255',
  'denied-peer-ip=172.16.0.0-172.31.255.255', 'denied-peer-ip=192.168.0.0-192.168.255.255',
  'denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
  'denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
  'log-file=stdout', 'no-stdout-log',
];
for (const [name, flag] of [['D4DA_TURN_LISTENING_IP', 'listening-ip'], ['D4DA_TURN_RELAY_IP', 'relay-ip'], ['D4DA_TURN_PUBLIC_IP', 'external-ip']]) {
  if (env[name]) { if (!isIP(env[name])) throw new Error('Invalid ' + name); lines.push(flag + '=' + env[name]); }
}
// Coturn maps another allocation on this NATed host back to its private IP
// before checking peer permissions. The VM installs a mandatory port filter
// before opting into this exact-address exception; other private peers stay denied.
if (env.D4DA_TURN_ALLOW_SELF_RELAY === '1') {
  if (isIP(env.D4DA_TURN_RELAY_IP ?? '') !== 4 || isIP(env.D4DA_TURN_PUBLIC_IP ?? '') !== 4 ||
      env.D4DA_TURN_RELAY_IP === env.D4DA_TURN_PUBLIC_IP) throw new Error('Self relay requires explicit IPv4 NAT mapping');
  lines.push('allowed-peer-ip=' + env.D4DA_TURN_RELAY_IP);
}
const publicConfig = { host, tlsCertificateFingerprint: certificate.fingerprint256, certificateExpiresAt: certificate.validTo,
  quotas,
  urls: [`turn:${host}:${listeningPort}?transport=udp`, `turn:${host}:${listeningPort}?transport=tcp`, `turns:${host}:${tlsPort}?transport=tcp`],
  relayPorts: { minimum, maximum }, selfRelayIp: env.D4DA_TURN_ALLOW_SELF_RELAY === '1' ? env.D4DA_TURN_RELAY_IP : null,
  secret: 'server environment only' };
if (process.argv.includes('--check')) console.log(JSON.stringify(publicConfig, null, 2));
else {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'd4da-turn-'));
  const filename = path.join(directory, 'turnserver.conf');
  await fs.writeFile(filename, lines.join('\n') + '\npidfile=' + path.join(directory, 'turn.pid') + '\n', { mode: 0o600 });
  try {
    console.log(JSON.stringify(publicConfig));
    const child = spawn(env.D4DA_TURNSERVER ?? 'turnserver', ['-c', filename], { stdio: 'inherit' });
    const stop = () => child.kill('SIGTERM');
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
    const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    process.exitCode = code ?? 1;
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
}
