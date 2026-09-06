import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inventory as listFiles } from './room-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');
const hash = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const read = name => fs.readFile(path.join(root, name));
const pin = JSON.parse(await read('vendor/forecast-model.json'));
const profile = JSON.parse(await read('src/rooms/doppler-profile.json'));
const inventory = JSON.parse(await read('src/rooms/doppler-inventory.json'));
if (pin.schema !== 'd4da.model-distribution/v1' || pin.modelRoot !== profile.identity.semanticRoot ||
    pin.inventoryHash !== profile.inventoryHash || hash(Buffer.from(JSON.stringify(inventory))) !== pin.inventoryHash ||
    pin.destination !== 'public' + profile.origin.replace(/\/$/, '') || !/^[a-z0-9.-]+\.tgz$/.test(pin.archive)) throw new Error('Model distribution differs from the application trust pin');
const archive = await read('vendor/' + pin.archive);
if (archive.length !== pin.sizeBytes || hash(archive) !== pin.sha256) throw new Error('Model distribution archive is corrupt');
const listed = execFileSync('tar', ['-tzf', path.join(root, 'vendor', pin.archive)], { encoding: 'utf8' }).trim().split('\n');
if (JSON.stringify([...listed].sort()) !== JSON.stringify([...pin.files].sort()) ||
    listed.some(name => name.startsWith('/') || name.split('/').some(part => !part || part === '.' || part === '..'))) throw new Error('Unexpected archive paths');
const temporary = path.join(root, 'public/forecast-models', '.prepare-' + randomUUID());
await fs.mkdir(temporary, { recursive: true });
try {
  execFileSync('tar', ['-xzf', path.join(root, 'vendor', pin.archive), '-C', temporary]);
  for (const file of inventory.files) {
    const bytes = await fs.readFile(path.join(temporary, file.path));
    if (bytes.length !== file.manifest.sizeBytes || hash(bytes) !== file.manifest.hash) throw new Error('Extracted model differs from its inventory: ' + file.path);
  }
  const destination = path.join(root, pin.destination);
  for (const name of pin.files) {
    const target = path.join(destination, name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const bytes = await fs.readFile(path.join(temporary, name));
    const previous = await fs.readFile(target).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    if (checkOnly) {
      if (!previous || hash(previous) !== hash(bytes)) throw new Error('Prepared model asset differs from its retained package: ' + name);
      continue;
    }
    if (previous && hash(previous) !== hash(bytes)) {
      const retained = path.join(root, 'artifacts/forecast-rooms/replaced-assets', hash(previous).slice(7));
      await fs.mkdir(path.dirname(retained), { recursive: true }); await fs.writeFile(retained, previous);
    }
    await fs.writeFile(target + '.preparing', bytes); await fs.rename(target + '.preparing', target);
  }
  const actual = (await listFiles(destination)).map(file => file.path).sort();
  if (JSON.stringify(actual) !== JSON.stringify([...pin.files].sort())) throw new Error('Unexpected files beside the distributable model; retain diagnostics outside public assets');
} finally { await fs.rm(temporary, { recursive: true, force: true }); }

// One owner for the existing DuckDB public asset paths, for dev and builds.
const duckdb = path.join(root, 'node_modules/@duckdb/duckdb-wasm/dist');
const workerFiles = (await fs.readdir(duckdb)).filter(name => /^duckdb-.*\.wasm$|^duckdb-browser-.*\.worker\.js$/.test(name));
await fs.mkdir(path.join(root, 'public/duckdb'), { recursive: true });
for (const name of workerFiles) {
  const target = path.join(root, 'public/duckdb', name);
  if (checkOnly) {
    if (hash(await fs.readFile(target)) !== hash(await fs.readFile(path.join(duckdb, name)))) throw new Error('Prepared DuckDB asset differs from its installed package: ' + name);
  } else await fs.copyFile(path.join(duckdb, name), target);
}
if (JSON.stringify((await fs.readdir(path.join(root, 'public/duckdb'))).sort()) !== JSON.stringify(workerFiles.sort())) throw new Error('Unexpected files beside the packaged DuckDB assets');
execFileSync(process.execPath, ['scripts/prepare-doppler-room.mjs'], { cwd: root, stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/prepare-room-starters.mjs', checkOnly ? '--check' : '--prepare-seed'], { cwd: root, stdio: 'inherit' });
process.stdout.write(JSON.stringify({ modelFiles: pin.files.length, archiveHash: pin.sha256,
  duckdbFiles: workerFiles.length, authority: pin.authority, releaseExpiresAt: pin.releaseExpiresAt }) + '\n');
