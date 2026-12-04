import fs from 'node:fs/promises';
import path from 'node:path';
import { inventory, sha256 } from './room-evidence.mjs';

const root = process.cwd(), output = path.resolve('artifacts/forecast-rooms/room-service-package');
const files = ['server/room-source-server.mjs', 'server/room-source.ts', 'server/room-network.mjs',
  'server/release-receipts.mjs', 'server/release-vintages.mjs', 'server/release-store.mjs',
  'server/vendor/reploid-turn/turn-credentials.js', 'server/vendor/reploid-turn/LICENSE', 'server/vendor/reploid-turn/provenance.json',
  'src/app/release/eia-calendar.ts',
  'src/lib/signed-record.ts', 'src/network/room-network-protocol.ts', 'src/rooms/types.ts', 'src/rooms/source-requests.ts', 'src/rooms/starter-catalog.json'];
await fs.rm(output, { recursive: true, force: true }); await fs.mkdir(output, { recursive: true });
for (const file of files) {
  const source = path.join(root, file), target = path.join(output, file);
  if (!(await fs.lstat(source)).isFile()) throw new Error('Service input must be a regular file: ' + file);
  await fs.mkdir(path.dirname(target), { recursive: true }); await fs.copyFile(source, target);
}
const definition = JSON.parse(await fs.readFile('server/package.json', 'utf8'));
definition.scripts.start = 'node --experimental-strip-types server/room-source-server.mjs';
await fs.writeFile(path.join(output, 'package.json'), JSON.stringify(definition, null, 2) + '\n');
await fs.writeFile(path.join(output, '.gcloudignore'), 'node_modules\n.git\n');
const outputs = await inventory(output);
const receipt = { schema: 'd4da.room-service-package/v1', recipe: 'scripts/build-room-service.mjs', outputs,
  outputHash: sha256(Buffer.from(JSON.stringify(outputs))), scope: 'Exact source package, no dependencies or credentials; deployment image and cloud state are separate evidence' };
await fs.writeFile(path.join(output, 'room-service-package.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify({ output, outputHash: receipt.outputHash, files: outputs.length }));
