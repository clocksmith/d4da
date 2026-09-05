import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(process.argv[2] ?? 'public/forecast-models/chronos-bolt-tiny-direct');
const pack = JSON.parse(await fs.readFile(path.join(root, 'pack.json'), 'utf8'));
const profile = JSON.parse(await fs.readFile(path.join(root, 'trust-profile.json'), 'utf8'));
const hash = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const files = [];
for (const filename of ['pack.json', 'release-events.json', ...pack.artifacts.map(a => a.path)]) {
  const file = path.resolve(root, filename);
  if (!file.startsWith(root + path.sep)) throw new Error('Escaping model artifact path');
  const bytes = await fs.readFile(file);
  const artifact = pack.artifacts.find(a => a.path === filename);
  if (artifact && (hash(bytes) !== artifact.hash || bytes.length !== artifact.sizeBytes)) throw new Error('Pack artifact changed: ' + filename);
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 1024 * 1024) {
    const part = bytes.subarray(offset, offset + 1024 * 1024);
    chunks.push({ hash: hash(part), sizeBytes: part.length });
  }
  files.push({ path: filename, manifest: { hash: hash(bytes), sizeBytes: bytes.length, chunks, encoding: 'doppler-pack' } });
}
const inventory = { schema: 'd4da.doppler-custody/v1', modelId: 'chronos-bolt-tiny', packRoot: pack.semanticRoot,
  envelopeDigest: profile.identity.envelopeDigest, files,
  rights: { sourceUrl: 'https://huggingface.co/amazon/chronos-bolt-tiny',
    licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0', attribution: 'Amazon Chronos-Bolt; Doppler WGSL lowering',
    share: true, execute: true, derivatives: true, expiresAt: null } };
const profilePath = path.resolve('src/rooms/doppler-profile.json');
const inventoryPath = path.resolve('src/rooms/doppler-inventory.json');
const pin = { ...profile, origin: '/forecast-models/' + path.basename(root) + '/',
  inventoryHash: hash(Buffer.from(JSON.stringify(inventory))) };
if (process.argv.includes('--pin')) {
  await fs.writeFile(profilePath, JSON.stringify(pin, null, 2) + '\n');
  await fs.writeFile(inventoryPath, JSON.stringify(inventory, null, 2) + '\n');
} else {
  if (JSON.stringify(JSON.parse(await fs.readFile(profilePath))) !== JSON.stringify(pin)) throw new Error('Application pin differs; inspect the release before explicit --pin');
  if (JSON.stringify(JSON.parse(await fs.readFile(inventoryPath))) !== JSON.stringify(inventory)) throw new Error('Application inventory differs from the exact model files');
}
await fs.writeFile(path.join(root, 'inventory.json'), JSON.stringify(inventory));
console.log(JSON.stringify({ inventory: path.join(root, 'inventory.json'), files: files.length,
  bytes: files.reduce((sum, file) => sum + file.manifest.sizeBytes, 0), profile: profilePath }));
