import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { inventory, sha256, sourceEvidence } from './room-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const startedAt = new Date().toISOString();
execFileSync(process.execPath, ['scripts/prepare-room-assets.mjs', '--check'], { cwd: root, stdio: 'inherit' });
const source = await sourceEvidence(root);
const code = await new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
  child.on('error', reject); child.on('exit', code => resolve(code));
});
if (code !== 0) throw new Error('Vite build failed: ' + code);
execFileSync(process.execPath, ['scripts/build-discoverability.mjs', '--target=app', '--out=dist'], { cwd: root, stdio: 'inherit' });
const after = await sourceEvidence(root);
if (source.sourceHash !== after.sourceHash) throw new Error('Source changed during compilation; the build cannot receive a coherent source receipt');
// Exclude the receipt from its own digest; Vite empties the previous build.
const outputs = await inventory(path.join(root, 'dist'));
const receipt = { schema: 'd4da.room-build/v1', startedAt, completedAt: new Date().toISOString(),
  command: ['npm', 'run', 'build', '--', ...process.argv.slice(2)], source, outputs,
  outputHash: sha256(Buffer.from(JSON.stringify(outputs))) };
const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
await fs.writeFile(path.join(root, 'dist/room-build.json'), bytes);
const directory = path.join(root, 'artifacts/forecast-rooms/builds'); await fs.mkdir(directory, { recursive: true });
await fs.writeFile(path.join(directory, sha256(bytes).slice(7) + '.json'), bytes);
process.stdout.write(JSON.stringify({ sourceHash: source.sourceHash, outputHash: receipt.outputHash, buildReceipt: 'dist/room-build.json' }) + '\n');
